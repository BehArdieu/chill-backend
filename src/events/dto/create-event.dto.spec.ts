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
});
