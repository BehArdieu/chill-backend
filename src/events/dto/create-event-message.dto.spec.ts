import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateEventMessageDto } from './create-event-message.dto';

function dto(body: object) {
  return plainToInstance(CreateEventMessageDto, body);
}

describe('CreateEventMessageDto', () => {
  it('accepte un texte trimé de 1 à 500 caractères', async () => {
    const short = dto({ body: '  a  ' });
    const long = dto({ body: 'b'.repeat(500) });

    expect(await validate(short)).toHaveLength(0);
    expect(short.body).toBe('a');
    expect(await validate(long)).toHaveLength(0);
  });

  it('rejette le vide, le trop long et un corps qui n’est pas une chaîne', async () => {
    const blank = await validate(dto({ body: '   ' }));
    const missing = await validate(dto({}));
    const tooLong = await validate(dto({ body: 'c'.repeat(501) }));
    const number = await validate(dto({ body: 12 }));

    expect(blank.length).toBeGreaterThan(0);
    expect(missing.length).toBeGreaterThan(0);
    expect(tooLong.length).toBeGreaterThan(0);
    expect(number.length).toBeGreaterThan(0);
  });
});
