import { canAccessEventMessages, messagePush, messagePushRecipients, toEventMessage } from './event-message';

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

  it('prévient le créateur et les inscrits, pas l’auteur, une seule fois', () => {
    const recipients = messagePushRecipients({
      authorId: 'Author',
      creator: { id: 'creator', expo_push_token: 'ExponentPushToken[creator]' },
      participants: [
        { id: 'author', expo_push_token: 'ExponentPushToken[author]' },
        { id: 'creator', expo_push_token: 'ExponentPushToken[creator]' },
        { id: 'lea', expo_push_token: '  ExponentPushToken[lea]  ' },
        { id: 'sans', expo_push_token: null },
      ],
    });

    expect(recipients).toEqual([
      { id: 'creator', token: 'ExponentPushToken[creator]' },
      { id: 'lea', token: 'ExponentPushToken[lea]' },
    ]);
  });

  it('annonce le nom de l’auteur et le titre de l’événement', () => {
    expect(messagePush('ExponentPushToken[abc]', 'Léa Martin', 'Pique-nique')).toEqual({
      to: 'ExponentPushToken[abc]',
      title: 'Nouveau message',
      body: 'Léa Martin sur Pique-nique',
      sound: 'default',
    });
  });
});
