export const INBOX_TYPES = {
  join: 'event_join',
  cancelled: 'event_cancelled',
  reminder: 'event_reminder',
  message: 'event_message',
  ticketPaid: 'ticket_paid',
} as const;

export type InboxType = (typeof INBOX_TYPES)[keyof typeof INBOX_TYPES];

export type InboxInput = {
  userId: string;
  type: InboxType;
  title: string;
  body: string;
  eventId: string;
};

export function toInboxRow(input: InboxInput) {
  return {
    user_id: input.userId,
    type: input.type,
    title: input.title,
    content: input.body,
    data: { event_id: input.eventId },
  };
}

type InboxWriter = {
  notification: {
    create(args: { data: ReturnType<typeof toInboxRow> }): Promise<unknown>;
  };
};

/** L'échec d'écriture ne doit pas empêcher l'envoi Expo. */
export async function saveInboxNotification(db: InboxWriter, input: InboxInput): Promise<void> {
  try {
    await db.notification.create({ data: toInboxRow(input) });
  } catch {
    console.error('Notification interne non enregistrée');
  }
}
