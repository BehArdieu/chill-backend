import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe = require('stripe');
import { PrismaService } from '../common/prisma/prisma.service';
import { saveInboxNotification } from '../notifications/inbox';
import { sendExpoPush } from '../notifications/expo-push';
import { snapshotFromStripeAccount, isUniqueViolation } from './stripe-connect';
import { stripeNotConfigured } from './stripe-connect.errors';
import {
  PaidNotice,
  canEnrollParticipant,
  paidEnrollmentNotices,
  paymentIntentIdOf,
  refundIdOf,
  stringField,
  webhookSigningSecrets,
} from './stripe-webhook';

const VERIFY_ONLY_KEY = 'sk_webhook_verify_only';

type TicketLock = {
  ticket_id: string;
  event_id: string;
  user_id: string;
  status: string;
  title: string;
  max_participants: number | null;
  created_by: string | null;
  participant_username: string;
  participant_first_name: string;
  participant_last_name: string;
  participant_token: string | null;
  creator_token: string | null;
};

type TicketRef = {
  ticket_id: string;
  event_id: string;
  user_id: string;
  status: string;
};

@Injectable()
export class StripeWebhookService {
  private verifier: Stripe | null = null;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
  ) {}

  async receive(raw: Buffer | undefined, signature: string | undefined): Promise<void> {
    const secrets = webhookSigningSecrets({
      STRIPE_WEBHOOK_SECRET: this.config.get<string>('STRIPE_WEBHOOK_SECRET'),
      STRIPE_CONNECT_WEBHOOK_SECRET: this.config.get<string>('STRIPE_CONNECT_WEBHOOK_SECRET'),
    });
    if (secrets.length === 0) {
      throw stripeNotConfigured();
    }
    if (!raw?.length || !signature?.trim()) {
      throw invalidSignature();
    }

    const event = this.verifiedEvent(raw, signature, secrets);

    try {
      await this.prisma.stripeEvent.create({
        data: { id: event.id, type: event.type },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return;
      }
      throw error;
    }

    try {
      await this.dispatch(event);
    } catch (error) {
      await this.prisma.stripeEvent.delete({ where: { id: event.id } }).catch(() => undefined);
      if (error instanceof BadRequestException) {
        throw error;
      }
      console.error(`Webhook Stripe non traité (${event.type})`);
      throw new InternalServerErrorException('Traitement du webhook Stripe impossible');
    }
  }

  private verifiedEvent(raw: Buffer, signature: string, secrets: string[]): Stripe.Event {
    const client = this.client();
    for (const secret of secrets) {
      try {
        return client.webhooks.constructEvent(raw, signature, secret);
      } catch {
        // L'autre endpoint Stripe (compte plateforme ou comptes connectés) a son propre secret.
      }
    }
    console.error('Signature Stripe invalide');
    throw invalidSignature();
  }

  private client(): Stripe {
    if (!this.verifier) {
      this.verifier = new Stripe(VERIFY_ONLY_KEY);
    }
    return this.verifier;
  }

  private async dispatch(event: Stripe.Event): Promise<void> {
    const object = event.data?.object as unknown as Record<string, unknown> | undefined;
    const payload = object && typeof object === 'object' ? object : {};

    if (event.type === 'payment_intent.succeeded') {
      await this.onPaymentSucceeded(payload);
      return;
    }
    if (event.type === 'payment_intent.payment_failed') {
      // Le PaymentIntent reste ouvert : le billet pending n'inscrit personne.
      return;
    }
    if (event.type === 'charge.refunded') {
      await this.onChargeRefunded(payload);
      return;
    }
    if (event.type === 'account.updated') {
      await this.onAccountUpdated(payload);
    }
  }

  private async onPaymentSucceeded(paymentIntent: Record<string, unknown>): Promise<void> {
    const paymentIntentId = stringField(paymentIntent, 'id');
    const ticketId = stringField(paymentIntent.metadata, 'chill_ticket_id');
    if (!paymentIntentId) {
      throw new Error('payment_intent_sans_id');
    }

    const enrolled = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<TicketLock[]>`
        SELECT
          t."id"::text AS ticket_id,
          t."event_id"::text AS event_id,
          t."user_id"::text AS user_id,
          t."status" AS status,
          e."title" AS title,
          e."max_participants" AS max_participants,
          e."created_by"::text AS created_by,
          pu."username" AS participant_username,
          pu."first_name" AS participant_first_name,
          pu."last_name" AS participant_last_name,
          pu."expo_push_token" AS participant_token,
          cu."expo_push_token" AS creator_token
        FROM "event_tickets" t
        JOIN "events" e ON e."id" = t."event_id"
        JOIN "users" pu ON pu."id" = t."user_id"
        LEFT JOIN "users" cu ON cu."id" = e."created_by"
        WHERE t."stripe_payment_intent_id" = ${paymentIntentId}
           OR (${ticketId ?? ''} <> '' AND t."id"::text = ${ticketId ?? ''})
        ORDER BY CASE WHEN t."stripe_payment_intent_id" = ${paymentIntentId} THEN 0 ELSE 1 END
        LIMIT 1
        FOR UPDATE OF t, e
      `;
      const ticket = rows[0];
      if (!ticket) {
        throw new Error('ticket_introuvable');
      }
      if (ticket.status === 'refunded') {
        return null;
      }
      if (ticket.status === 'pending') {
        await tx.eventTicket.update({
          where: { id: ticket.ticket_id },
          data: {
            status: 'paid',
            paid_at: new Date(),
            stripe_payment_intent_id: paymentIntentId,
          },
          select: { id: true },
        });
      }

      const existing = await tx.eventParticipant.findUnique({
        where: {
          event_id_user_id: {
            event_id: ticket.event_id,
            user_id: ticket.user_id,
          },
        },
        select: { user_id: true },
      });
      const participantsCount = await tx.eventParticipant.count({
        where: { event_id: ticket.event_id },
      });
      const max = ticket.max_participants == null ? null : Number(ticket.max_participants);
      if (!canEnrollParticipant(Boolean(existing), participantsCount, max)) {
        return null;
      }

      try {
        await tx.eventParticipant.create({
          data: {
            event_id: ticket.event_id,
            user_id: ticket.user_id,
            status: 'going',
          },
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          return null;
        }
        throw error;
      }

      return {
        eventId: ticket.event_id,
        eventTitle: ticket.title,
        participant: {
          id: ticket.user_id,
          username: ticket.participant_username,
          first_name: ticket.participant_first_name,
          last_name: ticket.participant_last_name,
          token: ticket.participant_token,
        },
        creator: ticket.created_by
          ? { id: ticket.created_by, token: ticket.creator_token }
          : null,
      };
    });

    if (!enrolled) {
      return;
    }
    await this.deliver(paidEnrollmentNotices(enrolled));
  }

  private async onChargeRefunded(charge: Record<string, unknown>): Promise<void> {
    const paymentIntentId = paymentIntentIdOf(charge.payment_intent);
    const ticketId = stringField(charge.metadata, 'chill_ticket_id');
    if (!paymentIntentId && !ticketId) {
      console.error('Webhook charge.refunded sans billet identifiable');
      return;
    }
    const refundId = refundIdOf(charge);

    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<TicketRef[]>`
        SELECT
          t."id"::text AS ticket_id,
          t."event_id"::text AS event_id,
          t."user_id"::text AS user_id,
          t."status" AS status
        FROM "event_tickets" t
        WHERE t."stripe_payment_intent_id" = ${paymentIntentId ?? ''}
           OR (${ticketId ?? ''} <> '' AND t."id"::text = ${ticketId ?? ''})
        ORDER BY CASE WHEN t."stripe_payment_intent_id" = ${paymentIntentId ?? ''} THEN 0 ELSE 1 END
        LIMIT 1
        FOR UPDATE OF t
      `;
      const ticket = rows[0];
      if (!ticket) {
        throw new Error('ticket_introuvable');
      }
      if (ticket.status !== 'refunded') {
        await tx.eventTicket.update({
          where: { id: ticket.ticket_id },
          data: {
            status: 'refunded',
            refunded_at: new Date(),
            ...(refundId ? { stripe_refund_id: refundId } : {}),
          },
          select: { id: true },
        });
      }
      await tx.eventParticipant.deleteMany({
        where: { event_id: ticket.event_id, user_id: ticket.user_id },
      });
    });
  }

  private async onAccountUpdated(account: Record<string, unknown>): Promise<void> {
    const id = stringField(account, 'id');
    if (!id) {
      return;
    }
    const snapshot = snapshotFromStripeAccount({
      id,
      charges_enabled: account.charges_enabled === true,
      payouts_enabled: account.payouts_enabled === true,
      details_submitted: account.details_submitted === true,
    });
    await this.prisma.stripeConnectAccount.updateMany({
      where: { stripe_account_id: snapshot.stripe_account_id },
      data: {
        charges_enabled: snapshot.charges_enabled,
        payouts_enabled: snapshot.payouts_enabled,
        details_submitted: snapshot.details_submitted,
      },
    });
  }

  private async deliver(notices: PaidNotice[]): Promise<void> {
    for (const notice of notices) {
      await saveInboxNotification(this.prisma, notice.inbox);
      if (!notice.push) {
        continue;
      }
      try {
        await sendExpoPush(notice.push);
      } catch {
        console.error('Push inscription confirmée non envoyé');
      }
    }
  }
}

function invalidSignature(): BadRequestException {
  return new BadRequestException({
    success: false,
    message: 'Signature Stripe invalide',
  });
}
