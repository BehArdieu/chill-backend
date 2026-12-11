/** Reprise au démarrage de Nest, puis toutes les minutes. */
export const REFUND_SWEEP_INTERVAL_MS = 60 * 1000;

export function ticketRefundIdempotencyKey(ticketId: string): string {
  return `ticket_refund_${ticketId}`;
}

export function ticketVoidIdempotencyKey(ticketId: string): string {
  return `ticket_void_${ticketId}`;
}

/** Destination charge : on inverse le transfert, et la commission seulement si elle a été prise. */
export function destinationRefundFlags(applicationFeeCents: number | null): {
  reverse_transfer: true;
  refund_application_fee?: true;
} {
  if ((applicationFeeCents ?? 0) > 0) {
    return { reverse_transfer: true, refund_application_fee: true };
  }
  return { reverse_transfer: true };
}

export function paymentIntentAlreadyCanceled(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const record = error as {
    code?: unknown;
    payment_intent?: { status?: unknown };
    raw?: { payment_intent?: { status?: unknown } };
  };
  if (record.code !== 'payment_intent_unexpected_state') {
    return false;
  }
  const status = record.payment_intent?.status ?? record.raw?.payment_intent?.status;
  return status === 'canceled';
}
