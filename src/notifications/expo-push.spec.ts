import { creatorJoinPush, EXPO_PUSH_URL, sendExpoPush } from './expo-push';

const joiner = { username: 'lea', first_name: 'Léa', last_name: 'Martin' };

describe('notification Expo après un join', () => {
  it('prévient le créateur avec le nom du participant et le titre', () => {
    const message = creatorJoinPush({
      creatorId: 'creator',
      creatorToken: 'ExponentPushToken[abc]',
      joinerId: 'joiner',
      joiner,
      eventTitle: 'Pique-nique',
    });

    expect(message).toEqual({
      to: 'ExponentPushToken[abc]',
      title: 'Nouvelle inscription',
      body: 'Léa Martin a rejoint ton événement Pique-nique',
      sound: 'default',
    });
  });

  it('n’envoie rien sans token, ni au participant qui est le créateur', () => {
    const base = {
      creatorId: 'creator',
      joinerId: 'joiner',
      joiner,
      eventTitle: 'Pique-nique',
    };

    expect(creatorJoinPush({ ...base, creatorToken: null })).toBeNull();
    expect(creatorJoinPush({ ...base, creatorToken: '   ' })).toBeNull();
    expect(
      creatorJoinPush({
        ...base,
        creatorId: 'Joiner',
        joinerId: 'joiner',
        creatorToken: 'ExponentPushToken[abc]',
      }),
    ).toBeNull();
  });

  it('poste le message sur l’API Expo et propage un échec HTTP', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const ok = jest.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: String(init?.body) });
      return new Response(JSON.stringify({ data: { status: 'ok' } }), { status: 200 });
    });

    const message = {
      to: 'ExponentPushToken[abc]',
      title: 'Nouvelle inscription',
      body: 'Léa Martin a rejoint ton événement Pique-nique',
      sound: 'default' as const,
    };
    await sendExpoPush(message, ok as unknown as typeof fetch);

    expect(calls).toEqual([{ url: EXPO_PUSH_URL, body: JSON.stringify(message) }]);

    const down = jest.fn(async () => new Response('nope', { status: 503 }));
    await expect(sendExpoPush(message, down as unknown as typeof fetch)).rejects.toThrow(
      'Expo Push HTTP 503',
    );

    const ticket = jest.fn(
      async () => new Response(JSON.stringify({ data: { status: 'error' } }), { status: 200 }),
    );
    await expect(sendExpoPush(message, ticket as unknown as typeof fetch)).rejects.toThrow(
      'Expo Push ticket error',
    );
  });
});
