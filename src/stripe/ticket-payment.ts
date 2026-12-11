import { MIN_PAID_EVENT_PRICE_CENTS } from '../events/event-price';

const REUSABLE_INTENT_STATUSES = new Set([
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
  'processing',
]);

export type PaymentIntentView = {
  id: string;
  status: string;
  amount: number;
  currency: string;
  client_secret: string | null;
};

export function applicationFeeCents(amountCents: number, bpsRaw: string | undefined): number {
  const trimmed = bpsRaw?.trim();
  if (!trimmed) {
    return 0;
  }
  const bps = Number(trimmed);
  if (!Number.isInteger(bps) || bps <= 0) {
    return 0;
  }
  const fee = Math.floor((amountCents * bps) / 10_000);
  if (fee <= 0) {
    return 0;
  }
  if (fee >= amountCents) {
    return amountCents - 1;
  }
  return fee;
}

export function paymentSeatTaken(input: {
  occupied: number;
  maxParticipants: number | null;
  hasOwnOpenTicket: boolean;
}): boolean {
  if (input.maxParticipants == null || input.hasOwnOpenTicket) {
    return false;
  }
  return input.occupied >= input.maxParticipants;
}

export function canReusePaymentIntent(
  intent: PaymentIntentView | null,
  ticket: { amount_cents: number; currency: string },
): 'reuse' | 'recreate' | 'already_paid' {
  if (!intent) {
    return 'recreate';
  }
  if (intent.status === 'succeeded') {
    return 'already_paid';
  }
  if (!REUSABLE_INTENT_STATUSES.has(intent.status) || !intent.client_secret) {
    return 'recreate';
  }
  if (intent.amount !== ticket.amount_cents) {
    return 'recreate';
  }
  if (intent.currency.toUpperCase() !== ticket.currency.toUpperCase()) {
    return 'recreate';
  }
  return 'reuse';
}

export function amountBelowMinimum(priceCents: number): boolean {
  return priceCents > 0 && priceCents < MIN_PAID_EVENT_PRICE_CENTS;
}
