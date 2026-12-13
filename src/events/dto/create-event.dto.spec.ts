import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateEventDto } from './create-event.dto';

const base = {
  title: 'Run afterwork',
  category: 'Sport',
  start_date: '2026-12-20T18:00:00.000Z',
  passion: 'sport',
  max_participants: 12,
};

function dto(overrides: object) {
  return plainToInstance(CreateEventDto, { ...base, ...overrides });
}

describe('CreateEventDto', () => {
  it('accepte un slug connu et un max_participants entier positif', async () => {
    const errors = await validate(dto({}));
    expect(errors).toHaveLength(0);
  });

  it('accepte une création sans category et une création qui l\'envoie encore', async () => {
    const without = { ...base } as Partial<typeof base>;
    delete without.category;
    const omitted = await validate(plainToInstance(CreateEventDto, without));
    const legacy = await validate(dto({ category: 'Sport' }));

    expect(omitted).toHaveLength(0);
    expect(legacy).toHaveLength(0);
  });

  it('accepte un événement gratuit et un prix en centimes', async () => {
    const free = await validate(dto({}));
    const priced = dto({ price_cents: 1500, currency: 'eur' });

    expect(free).toHaveLength(0);
    expect(await validate(priced)).toHaveLength(0);
    expect(priced.price_cents).toBe(1500);
    expect(priced.currency).toBe('EUR');
  });

  it('rejette un prix négatif, trop haut, fractionnaire, ou une autre devise', async () => {
    const negative = await validate(dto({ price_cents: -1 }));
    const tooHigh = await validate(dto({ price_cents: 100_001 }));
    const fraction = await validate(dto({ price_cents: 10.5 }));
    const currency = await validate(dto({ currency: 'USD' }));

    expect(negative.length).toBeGreaterThan(0);
    expect(tooHigh.length).toBeGreaterThan(0);
    expect(fraction.length).toBeGreaterThan(0);
    expect(currency.length).toBeGreaterThan(0);
  });

  it('rejette un slug invalide et un max_participants absent, nul ou négatif', async () => {
    const invalidSlug = await validate(dto({ passion: 'danse' }));
    const missingPassion = await validate(dto({ passion: undefined }));
    const missingMax = await validate(dto({ max_participants: undefined }));
    const zero = await validate(dto({ max_participants: 0 }));
    const negative = await validate(dto({ max_participants: -3 }));

    expect(invalidSlug.length).toBeGreaterThan(0);
    expect(missingPassion.length).toBeGreaterThan(0);
    expect(missingMax.length).toBeGreaterThan(0);
    expect(zero.length).toBeGreaterThan(0);
    expect(negative.length).toBeGreaterThan(0);
  });

  it('accepte image_url et video_url en https, ou aucun média', async () => {
    const media = dto({
      image_url: ' https://cdn.example.com/events/a/photo.jpg ',
      video_url: 'https://cdn.example.com/events/a/teaser.mp4',
    });

    expect(await validate(media)).toHaveLength(0);
    expect(media.image_url).toBe('https://cdn.example.com/events/a/photo.jpg');
    expect(await validate(dto({}))).toHaveLength(0);
  });

  it('rejette un média qui n’est pas une URL https', async () => {
    for (const bad of ['http://cdn.example.com/a.jpg', 'ftp://cdn.example.com/a.jpg', 'javascript:alert(1)', 'photo.jpg', '', 42]) {
      expect((await validate(dto({ image_url: bad }))).length).toBeGreaterThan(0);
      expect((await validate(dto({ video_url: bad }))).length).toBeGreaterThan(0);
    }
    const tooLong = `https://cdn.example.com/${'a'.repeat(2100)}.jpg`;
    expect((await validate(dto({ image_url: tooLong }))).length).toBeGreaterThan(0);
  });
});
