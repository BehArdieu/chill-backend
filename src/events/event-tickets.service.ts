import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { isEventOrganizer } from './event-capacity';
import { joinRequiresPayment } from './event-price';
import { StripePaymentApi } from '../stripe/stripe-payment.api';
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
  ) {}

  async getMine(eventId: string, userId: string) {
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; status: string; amount_cents: number; currency: string }>
    >`
      SELECT "id"::text AS id, "status", "amount_cents", "currency"
      FROM "event_tickets"
      WHERE "event_id"::text = ${eventId}
        AND "user_id"::text = ${userId}
    `;
    const ticket = rows[0];
    if (!ticket) {
      throw new NotFoundException('Billet non trouvé');
    }
    return {
      ticket_id: ticket.id,
      status: ticket.status,
      amount_cents: ticket.amount_cents,
      currency: ticket.currency,
    };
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
        }>
      >`
        SELECT "id"::text AS id, "created_by"::text AS created_by, "is_active",
               "price_cents", "currency", "max_participants"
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
