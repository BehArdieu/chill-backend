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
});
