import { EVENT_CURRENCY, isPriceChange, MAX_EVENT_PRICE_CENTS } from './event-price';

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
});