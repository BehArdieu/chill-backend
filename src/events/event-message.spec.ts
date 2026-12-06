import { canAccessEventMessages, toEventMessage } from './event-message';

describe('fil de messages d’un événement', () => {
  it('ouvre le fil au créateur et aux inscrits seulement', () => {
    expect(canAccessEventMessages(true, false)).toBe(true);
    expect(canAccessEventMessages(false, true)).toBe(true);
    expect(canAccessEventMessages(false, false)).toBe(false);
  });

  it('expose l’auteur avec son nom affiché', () => {
    const createdAt = new Date('2026-12-06T19:00:00.000Z');
    expect(
      toEventMessage({
        id: 'msg',
        body: 'Salut',
        created_at: createdAt,
        author_id: 'lea',
        author: { id: 'lea', username: 'lea', first_name: 'Léa', last_name: 'Martin' },
      }),
    ).toEqual({
      id: 'msg',
      body: 'Salut',
      created_at: createdAt,
      author: { id: 'lea', name: 'Léa Martin' },
    });
  });
});
