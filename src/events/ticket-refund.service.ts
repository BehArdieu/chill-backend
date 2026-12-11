import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { StripePaymentApi } from '../stripe/stripe-payment.api';
import {
  REFUND_SWEEP_INTERVAL_MS,
  ticketRefundIdempotencyKey,
  ticketVoidIdempotencyKey,
} from '../stripe/ticket-refund';

type DueTicket = {
  ticket_id: string;
  status: string;
  stripe_payment_intent_id: string;
};

@Injectable()
export class TicketRefundService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private prisma: PrismaService,
    private payments: StripePaymentApi,
  ) {}

  onModuleInit() {
    void this.recover();
    this.timer = setInterval(() => void this.recover(), REFUND_SWEEP_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  /**
   * Reprend les billets d’événements annulés : remboursement des paid,
   * annulation des PaymentIntent pending. N’échoue jamais l’appelant.
   */
  async recover(): Promise<void> {
    if (this.running) {
      return;
    }
    if (!this.payments.hasSecretKey()) {
      return;
    }
    this.running = true;
    try {
      const tickets = await this.prisma.$queryRaw<DueTicket[]>`
        SELECT t."id"::text AS ticket_id, t."status", t."stripe_payment_intent_id"
        FROM "event_tickets" t
        JOIN "events" e ON e."id" = t."event_id"
        WHERE e."is_active" = false
          AND t."stripe_payment_intent_id" IS NOT NULL
          AND (
            (t."status" = 'paid' AND t."stripe_refund_id" IS NULL)
            OR (t."status" = 'pending' AND t."intent_voided_at" IS NULL)
          )
        LIMIT 50
      `;
      for (const ticket of tickets) {
        await this.settle(ticket);
      }
    } catch {
      console.error('Reprise des remboursements interrompue');
    } finally {
      this.running = false;
    }
  }

  private async settle(ticket: DueTicket): Promise<void> {
    try {
      if (ticket.status === 'paid') {
        const refundId = await this.payments.refundDestinationCharge({
          paymentIntentId: ticket.stripe_payment_intent_id,
          idempotencyKey: ticketRefundIdempotencyKey(ticket.ticket_id),
        });
        await this.prisma.eventTicket.update({
          where: { id: ticket.ticket_id },
          data: { stripe_refund_id: refundId },
          select: { id: true },
        });
        return;
      }
      await this.payments.cancelOpenPaymentIntent(
        ticket.stripe_payment_intent_id,
        ticketVoidIdempotencyKey(ticket.ticket_id),
      );
      await this.prisma.eventTicket.update({
        where: { id: ticket.ticket_id },
        data: { intent_voided_at: new Date() },
        select: { id: true },
      });
    } catch {
      console.error(`Remboursement du billet ${ticket.ticket_id} non abouti`);
    }
  }
}
