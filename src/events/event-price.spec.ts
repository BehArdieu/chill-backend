import { EVENT_CURRENCY, isPriceChange, MAX_EVENT_PRICE_CENTS, paidEventNeedsOnboarding } from './event-price';

const current = { price_cents: 1500, currency: EVENT_CURRENCY };

describe('prix d’un événement', () => {
  it('borne le billet à 1 000 euros', () => {
    expect(MAX_EVENT_PRICE_CENTS).toBe(100_000);
    expect(EVENT_CURRENCY).toBe('EUR');
  });

  it('détecte un changement de montant et ignore un prix identique ou absent', () => {
    expect(isPriceChange(current, {})).toBe(false);
    expect(isPriceChange(current, { price_cents: 1500, currency: 'EUR' })).toBe(false);
    expect(isPriceChange(current, { price_cents: 0 })).toBe(true);
    expect(isPriceChange(current, { currency: 'USD' })).toBe(true);
  });

  it('exige Stripe seulement pour un prix supérieur à 0 sans encaissement', () => {
    expect(paidEventNeedsOnboarding(0, false)).toBe(false);
    expect(paidEventNeedsOnboarding(50, true)).toBe(false);
    expect(paidEventNeedsOnboarding(50, false)).toBe(true);
  });
});