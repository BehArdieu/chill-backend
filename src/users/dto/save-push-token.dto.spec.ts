import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { SavePushTokenDto } from './save-push-token.dto';

function dto(body: object) {
  return plainToInstance(SavePushTokenDto, body);
}

describe('SavePushTokenDto', () => {
  it('accepte un token Expo, y compris avec des espaces autour', async () => {
    const classic = await validate(dto({ token: 'ExponentPushToken[abc_DEF-123]' }));
    const trimmed = await validate(dto({ token: '  ExpoPushToken[abc]  ' }));
    expect(classic).toHaveLength(0);
    expect(trimmed).toHaveLength(0);
    expect(dto({ token: '  ExpoPushToken[abc]  ' }).token).toBe('ExpoPushToken[abc]');
  });

  it('rejette un token vide, trop long ou qui n’est pas un token Expo', async () => {
    const missing = await validate(dto({}));
    const blank = await validate(dto({ token: '   ' }));
    const raw = await validate(dto({ token: 'pas-un-token' }));
    const tooLong = await validate(dto({ token: `ExponentPushToken[${'a'.repeat(500)}]` }));

    expect(missing.length).toBeGreaterThan(0);
    expect(blank.length).toBeGreaterThan(0);
    expect(raw.length).toBeGreaterThan(0);
    expect(tooLong.length).toBeGreaterThan(0);
  });
});
