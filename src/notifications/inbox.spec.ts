import { INBOX_TYPES, saveInboxNotification, toInboxRow } from './inbox';

describe('notification interne', () => {
  it('reprend le titre, le corps et event_id du push', () => {
    expect(toInboxRow({
      userId: 'creator',
      type: INBOX_TYPES.join,
      title: 'Nouvelle inscription',
      body: 'Léa a rejoint',
      eventId: 'evt-1',
    })).toEqual({
      user_id: 'creator',
      type: 'event_join',
      title: 'Nouvelle inscription',
      content: 'Léa a rejoint',
      data: { event_id: 'evt-1' },
    });
  });

  it('couvre les envois', () => {
    expect(Object.values(INBOX_TYPES).sort()).toEqual([
      'event_cancelled',
      'event_join',
      'event_message',
      'event_reminder',
      'ticket_paid',
    ]);
  });

  it('n’interrompt pas le push si l’écriture échoue', async () => {
    const db = {
      notification: {
        create: () => Promise.reject(new Error('db')),
      },
    };

    await expect(saveInboxNotification(db, {
      userId: 'creator',
      type: INBOX_TYPES.reminder,
      title: 'Ça commence bientôt',
      body: 'Pique-nique',
      eventId: 'evt-1',
    })).resolves.toBeUndefined();
  });
});
