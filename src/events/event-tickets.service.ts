import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../common/prisma/prisma.service';
import { isEventOrganizer, participantName } from './event-capacity';
import { eventAlreadyStarted, isEventStarted } from './event-past';
import { joinRequiresPayment } from './event-price';
import {
  checkInForbidden,
  qrExpired,
  qrExpirySeconds,
  qrInvalid,
  qrNotConfigured,
  readTicketQr,
  signTicketQr,
  ticketNotPaid,
} from './ticket-qr';
import { StripePaymentApi } from '../stripe/stripe-payment.api';
import { TicketRefundService } from './ticket-refund.service';
import { stripeNotConfigured } from '../stripe/stripe-connect.errors';
import {
  alreadyPaid,
  amountBelowMinimumError,
  eventIsFree,
  organizerChargesRequired,
  ticketRefunded,
} from '../stripe/ticket-payment.errors';
import {
  amountBelowMinimum,
  applicationFeeCents,
  canReusePaymentIntent,
  paymentSeatTaken,
} from '../stripe/ticket-payment';

type TicketScan = {
  id: string;
  status: string;
  checked_in_at: Date | string | null;
  user_id: string;
  username: string;
  first_name: string;
  last_name: string;
};

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

type TicketRow = {
  id: string;
  event_id: string;
  user_id: string;
  status: string;
  amount_cents: number;
  currency: string;
  stripe_payment_intent_id: string | null;
};

@Injectable()
export class EventTicketsService {
  constructor(
    private prisma: PrismaService,
    private payments: StripePaymentApi,
    private config: ConfigService,
    private ticketRefunds: TicketRefundService,
  ) {}

  async getMine(eventId: string, userId: string) {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        status: string;
        amount_cents: number;
        currency: string;
        start_date: Date | string;
        end_date: Date | string | null;
        is_active: boolean;
        stripe_refund_id: string | null;
        stripe_payment_intent_id: string | null;
        intent_voided_at: Date | string | null;
        image_url?: string | null;
        video_url?: string | null;
      }>
    >`
      SELECT t."id"::text AS id, t."status", t."amount_cents", t."currency",
             t."stripe_refund_id", t."stripe_payment_intent_id", t."intent_voided_at",
             e."start_date", e."end_date", e."is_active", e."image_url", e."video_url"
      FROM "event_tickets" t
      JOIN "events" e ON e."id" = t."event_id"
      WHERE t."event_id"::text = ${eventId}
        AND t."user_id"::text = ${userId}
    `;
    const ticket = rows[0];
    if (!ticket) {
      throw new NotFoundException('Billet non trouvé');
    }
    const refundDue = ticket.status === 'paid' && !ticket.stripe_refund_id;
    const voidDue = ticket.status === 'pending'
      && Boolean(ticket.stripe_payment_intent_id)
      && !ticket.intent_voided_at;
    if (ticket.is_active === false && (refundDue || voidDue)) {
      void this.ticketRefunds.recover();
    }
    const data = {
      ticket_id: ticket.id,
      status: ticket.status,
      amount_cents: ticket.amount_cents,
      currency: ticket.currency,
      event: {
        image_url: ticket.image_url ?? null,
        video_url: ticket.video_url ?? null,
      },
    };
    if (ticket.status !== 'paid') {
      return data;
    }
    const secret = this.qrSecret();
    if (!secret) {
      throw qrNotConfigured();
    }
    const start = asDate(ticket.start_date);
    const end = ticket.end_date == null ? null : asDate(ticket.end_date);
    return {
      ...data,
      qr_token: signTicketQr({
        ticket_id: ticket.id,
        event_id: eventId,
        exp: qrExpirySeconds(start, end),
      }, secret),
    };
  }

  async checkIn(eventId: string, userId: string, token: string) {
    const secret = this.qrSecret();
    if (!secret) {
      throw qrNotConfigured();
    }

    const events = await this.prisma.$queryRaw<
      Array<{ id: string; created_by: string | null }>
    >`
      SELECT "id"::text AS id, "created_by"::text AS created_by
      FROM "events"
      WHERE "id"::text = ${eventId}
    `;
    const event = events[0];
    if (!event) {
      throw new NotFoundException('Événement non trouvé');
    }
    if (!isEventOrganizer(event.created_by, userId)) {
      throw checkInForbidden();
    }

    const qr = readTicketQr(token, secret, new Date());
    if (!qr.ok) {
      throw ('reason' in qr && qr.reason === 'expired') ? qrExpired() : qrInvalid();
    }
    if (qr.payload.event_id.toLowerCase() !== eventId.toLowerCase()) {
      throw qrInvalid();
    }

    const tickets = await this.prisma.$queryRaw<TicketScan[]>`
      SELECT t."id"::text AS id, t."status", t."checked_in_at",
             t."user_id"::text AS user_id,
             u."username", u."first_name", u."last_name"
      FROM "event_tickets" t
      JOIN "users" u ON u."id" = t."user_id"
      WHERE t."id"::text = ${qr.payload.ticket_id}
        AND t."event_id"::text = ${eventId}
    `;
    const ticket = tickets[0];
    if (!ticket) {
      throw new NotFoundException('Billet non trouvé');
    }
    if (ticket.status === 'refunded') {
      throw ticketRefunded();
    }
    if (ticket.status !== 'paid') {
      throw ticketNotPaid();
    }

    const participant = {
      id: ticket.user_id,
      name: participantName(ticket),
    };
    if (ticket.checked_in_at) {
      return {
        status: 'already_checked_in' as const,
        ticket_id: ticket.id,
        participant,
        checked_in_at: asDate(ticket.checked_in_at),
      };
    }

    const stamped = await this.prisma.$queryRaw<Array<{ checked_in_at: Date }>>`
      UPDATE "event_tickets"
      SET "checked_in_at" = CURRENT_TIMESTAMP
      WHERE "id"::text = ${ticket.id}
        AND "event_id"::text = ${eventId}
        AND "status" = 'paid'
        AND "checked_in_at" IS NULL
      RETURNING "checked_in_at"
    `;
    if (!stamped[0]) {
      const again = await this.prisma.$queryRaw<Array<{ checked_in_at: Date | null }>>`
        SELECT "checked_in_at"
        FROM "event_tickets"
        WHERE "id"::text = ${ticket.id}
          AND "event_id"::text = ${eventId}
      `;
      if (!again[0]?.checked_in_at) {
        throw ticketNotPaid();
      }
      return {
        status: 'already_checked_in' as const,
        ticket_id: ticket.id,
        participant,
        checked_in_at: asDate(again[0].checked_in_at),
      };
    }

    return {
      status: 'checked_in' as const,
      ticket_id: ticket.id,
      participant,
      checked_in_at: asDate(stamped[0].checked_in_at),
    };
  }

  private qrSecret(): string | null {
    const value = this.config.get<string>('TICKET_QR_SECRET')?.trim();
    return value || null;
  }

  async createPaymentIntent(eventId: string, userId: string) {
    if (!this.payments.isConfigured()) {
      throw stripeNotConfigured();
    }
    const publishableKey = this.payments.publishableKey();
    if (!publishableKey) {
      throw stripeNotConfigured();
    }

    const prepared = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          created_by: string | null;
          is_active: boolean;
          price_cents: number;
          currency: string;
          max_participants: number | null;
          start_date: Date | string;
        }>
      >`
        SELECT "id"::text AS id, "created_by"::text AS created_by, "is_active",
               "price_cents", "currency", "max_participants", "start_date"
        FROM "events"
        WHERE "id"::text = ${eventId}
        FOR UPDATE
      `;
      const event = locked[0];
      if (!event) {
        throw new NotFoundException('Événement non trouvé');
      }
      if (isEventOrganizer(event.created_by, userId)) {
        throw new ForbiddenException('Vous ne pouvez pas rejoindre un événement que vous organisez');
      }
      if (!event.is_active) {
        throw new ConflictException('Événement annulé');
      }
      if (isEventStarted(event.start_date)) {
        throw eventAlreadyStarted();
      }
      if (!joinRequiresPayment(event.price_cents)) {
        throw eventIsFree();
      }
      if (amountBelowMinimum(event.price_cents)) {
        throw amountBelowMinimumError();
      }
      if (!event.created_by) {
        throw organizerChargesRequired();
      }

      const connect = await tx.stripeConnectAccount.findUnique({
        where: { user_id: event.created_by },
        select: { stripe_account_id: true, charges_enabled: true },
      });
      if (!connect?.charges_enabled) {
        throw organizerChargesRequired();
      }

      const existing = await tx.eventTicket.findUnique({
        where: { event_id_user_id: { event_id: event.id, user_id: userId } },
      });
      if (existing?.status === 'paid') {
        throw alreadyPaid();
      }
      if (existing?.status === 'refunded') {
        throw ticketRefunded();
      }

      const occupied = await tx.eventTicket.count({
        where: {
          event_id: event.id,
          status: { in: ['pending', 'paid'] },
        },
      });
      if (paymentSeatTaken({
        occupied,
        maxParticipants: event.max_participants,
        hasOwnOpenTicket: existing?.status === 'pending',
      })) {
        throw new ConflictException('Événement complet');
      }

      if (existing) {
        return { ticket: existing as TicketRow, destination: connect.stripe_account_id };
      }

      const created = await tx.eventTicket.create({
        data: {
          event_id: event.id,
          user_id: userId,
          status: 'pending',
          amount_cents: event.price_cents,
          currency: event.currency,
        },
      });
      return { ticket: created as TicketRow, destination: connect.stripe_account_id };
    });

    const customerId = await this.ensureCustomer(userId);
    const clientSecret = await this.ensureIntent(prepared.ticket, prepared.destination, customerId);
    const ephemeralKey = await this.payments.createEphemeralKey(customerId);

    return {
      ticket_id: prepared.ticket.id,
      client_secret: clientSecret,
      ephemeral_key: ephemeralKey,
      customer_id: customerId,
      publishable_key: publishableKey,
      amount_cents: prepared.ticket.amount_cents,
      currency: prepared.ticket.currency,
    };
  }

  private async ensureCustomer(userId: string): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ stripe_customer_id: string | null; email: string }>
      >`
        SELECT "stripe_customer_id", "email"
        FROM "users"
        WHERE "id"::text = ${userId}
        FOR UPDATE
      `;
      const user = rows[0];
      if (!user) {
        throw new NotFoundException('Utilisateur non trouvé');
      }
      if (user.stripe_customer_id) {
        return user.stripe_customer_id;
      }
      const customerId = await this.payments.createCustomer({
        userId,
        email: user.email,
      });
      await tx.user.update({
        where: { id: userId },
        data: { stripe_customer_id: customerId },
        select: { id: true },
      });
      return customerId;
    });
  }

  private async ensureIntent(ticket: TicketRow, destination: string, customerId: string): Promise<string> {
    if (ticket.stripe_payment_intent_id) {
      const current = await this.payments.retrievePaymentIntent(ticket.stripe_payment_intent_id);
      const decision = canReusePaymentIntent(current, ticket);
      if (decision === 'already_paid') {
        throw alreadyPaid();
      }
      if (decision === 'reuse' && current.client_secret) {
        return current.client_secret;
      }
    }

    const created = await this.payments.createPaymentIntent({
      amountCents: ticket.amount_cents,
      currency: ticket.currency,
      customerId,
      destinationAccountId: destination,
      applicationFeeCents: applicationFeeCents(ticket.amount_cents, this.payments.applicationFeeBpsRaw()),
      ticketId: ticket.id,
      eventId: ticket.event_id,
      userId: ticket.user_id,
      idempotencyKey: `ticket_${ticket.id}_${ticket.stripe_payment_intent_id ?? 'new'}`,
    });
    await this.prisma.eventTicket.update({
      where: { id: ticket.id },
      data: { stripe_payment_intent_id: created.id },
      select: { id: true },
    });
    ticket.stripe_payment_intent_id = created.id;
    return created.client_secret;
  }
}
