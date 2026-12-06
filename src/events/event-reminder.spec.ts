import {
  REMINDER_LEAD_MS,
  isReminderDue,
  reminderPush,
  reminderRecipients,
} from './event-reminder';

const now = new Date('2026-12-06T18:00:00.000Z');

describe('rappel 30 minutes avant un événement', () => {
  it('est dû dans la fenêtre ouverte avant le début, pas au-delà ni après', () => {
    expect(isReminderDue(new Date(now.getTime() + REMINDER_LEAD_MS), now)).toBe(true);
    expect(isReminderDue(new Date(now.getTime() + 60_000), now)).toBe(true);
    expect(isReminderDue(new Date(now.getTime() + REMINDER_LEAD_MS + 1), now)).toBe(false);
    expect(isReminderDue(now, now)).toBe(false);
    expect(isReminderDue(new Date(now.getTime() - 1), now)).toBe(false);
  });

  it('prévient le créateur et les inscrits qui ont un token, une seule fois chacun', () => {
    const recipients = reminderRecipients({
      creator: { id: 'Creator', expo_push_token: ' ExponentPushToken[creator] ' },
      participants: [
        { id: 'creator', expo_push_token: 'ExponentPushToken[creator]' },
        { id: 'lea', expo_push_token: 'ExponentPushToken[lea]' },
        { id: 'sans', expo_push_token: null },
        { id: 'vide', expo_push_token: '   ' },
      ],
    });

    expect(recipients).toEqual([
      { id: 'Creator', token: 'ExponentPushToken[creator]' },
      { id: 'lea', token: 'ExponentPushToken[lea]' },
    ]);
  });

  it('met le titre de l’événement dans le corps', () => {
    expect(reminderPush('ExponentPushToken[abc]', 'Pique-nique')).toEqual({
      to: 'ExponentPushToken[abc]',
      title: 'Ça commence bientôt',
      body: 'Pique-nique',
      sound: 'default',
    });
  });
});
