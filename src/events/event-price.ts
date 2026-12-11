export const MAX_EVENT_PRICE_CENTS = 100_000;
export const MIN_PAID_EVENT_PRICE_CENTS = 50;
export const EVENT_CURRENCY = 'EUR';

export function joinRequiresPayment(priceCents: number): boolean {
  return priceCents > 0;
}

export function paidEventNeedsOnboarding(priceCents: number, chargesEnabled: boolean): boolean {
  return priceCents > 0 && !chargesEnabled;
}

export function isPriceChange(
  current: { price_cents: number; currency: string },
  next: { price_cents?: number; currency?: string },
): boolean {
  if (next.price_cents !== undefined && next.price_cents !== current.price_cents) {
    return true;
  }
  if (next.currency !== undefined && next.currency !== current.currency) {
    return true;
  }
  return false;
}
