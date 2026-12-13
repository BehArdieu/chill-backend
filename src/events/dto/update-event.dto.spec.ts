import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UpdateEventDto } from './update-event.dto';

function dto(body: object) {
  return plainToInstance(UpdateEventDto, body);
}

describe('UpdateEventDto', () => {
  it('accepte un seul champ parmi la date, le lieu et les places', async () => {
    const date = await validate(dto({ start_date: '2026-12-15T18:00:00.000Z' }));
    const place = dto({ address: '  Parc  ' });
    const seats = await validate(dto({ max_participants: 4 }));

    expect(date).toHaveLength(0);
    expect(await validate(place)).toHaveLength(0);
    expect(place.address).toBe('Parc');
    expect(seats).toHaveLength(0);
  });

  it('accepte un prix entier et normalise la devise', async () => {
    const price = dto({ price_cents: 0, currency: ' eur ' });

    expect(await validate(price)).toHaveLength(0);
    expect(price.price_cents).toBe(0);
    expect(price.currency).toBe('EUR');
  });

  it('rejette un prix hors bornes ou une autre devise', async () => {
    const negative = await validate(dto({ price_cents: -1 }));
    const tooHigh = await validate(dto({ price_cents: 100_001 }));
    const fraction = await validate(dto({ price_cents: 1.5 }));
    const currency = await validate(dto({ currency: 'USD' }));

    expect(negative.length).toBeGreaterThan(0);
    expect(tooHigh.length).toBeGreaterThan(0);
    expect(fraction.length).toBeGreaterThan(0);
    expect(currency.length).toBeGreaterThan(0);
  });

  it('rejette une date invalide, un lieu vide et une capacité trop basse', async () => {
    const date = await validate(dto({ start_date: 'mardi' }));
    const place = await validate(dto({ address: '   ' }));
    const zero = await validate(dto({ max_participants: 0 }));
    const fraction = await validate(dto({ max_participants: 1.5 }));

    expect(date.length).toBeGreaterThan(0);
    expect(place.length).toBeGreaterThan(0);
    expect(zero.length).toBeGreaterThan(0);
    expect(fraction.length).toBeGreaterThan(0);
  });

  it('accepte une image https, null pour la retirer, et rien pour la laisser', async () => {
    const set = dto({ image_url: 'https://cdn.example.com/events/a/photo.webp' });
    const clear = dto({ image_url: null, video_url: null });

    expect(await validate(set)).toHaveLength(0);
    expect(await validate(clear)).toHaveLength(0);
    expect(clear.image_url).toBeNull();
    expect(dto({}).image_url).toBeUndefined();
  });

  it('rejette un média non https', async () => {
    for (const bad of ['http://cdn.example.com/a.jpg', 'data:image/png;base64,AAAA', 'not a url', '', 7]) {
      expect((await validate(dto({ image_url: bad }))).length).toBeGreaterThan(0);
      expect((await validate(dto({ video_url: bad }))).length).toBeGreaterThan(0);
    }
  });
});
