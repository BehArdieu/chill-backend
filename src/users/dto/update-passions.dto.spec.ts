import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { PASSION_SLUGS, UpdatePassionsDto } from './update-passions.dto';

function dto(body: object) {
  return plainToInstance(UpdatePassionsDto, body);
}

describe('UpdatePassionsDto', () => {
  it('accepte la liste autorisée, y compris vide', async () => {
    const all = await validate(dto({ passions: [...PASSION_SLUGS] }));
    const empty = await validate(dto({ passions: [] }));
    expect(all).toHaveLength(0);
    expect(empty).toHaveLength(0);
  });

  it('rejette un slug inconnu, un doublon et un corps sans tableau', async () => {
    const unknown = await validate(dto({ passions: ['sport', 'danse'] }));
    const duplicate = await validate(dto({ passions: ['sport', 'sport'] }));
    const missing = await validate(dto({}));
    const notArray = await validate(dto({ passions: 'sport' }));

    expect(unknown.length).toBeGreaterThan(0);
    expect(duplicate.length).toBeGreaterThan(0);
    expect(missing.length).toBeGreaterThan(0);
    expect(notArray.length).toBeGreaterThan(0);
  });
});
