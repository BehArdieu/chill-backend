import { ExpoPushMessage } from '../notifications/expo-push';

/** Le rappel part dans les 30 minutes qui précèdent le début, jamais après. */
export const REMINDER_LEAD_MS = 30 * 60 * 1000;

/** Contrôle au démarrage de Nest, puis toutes les minutes. */
export const REMINDER_INTERVAL_MS = 60 * 1000;

export function isReminderDue(start: Date, now: Date): boolean {
  const remaining = start.getTime() - now.getTime();
  return remaining > 0 && remaining <= REMINDER_LEAD_MS;
}

type Person = { id: string; expo_push_token: string | null };

export function reminderRecipients(input: {
  creator: Person;
  participants: Person[];
}): Array<{ id: string; token: string }> {
  const seen = new Set<string>();
  const recipients: Array<{ id: string; token: string }> = [];

  for (const person of [input.creator, ...input.participants]) {
    const token = person.expo_push_token?.trim();
    const id = person.id.toLowerCase();
    if (!token || seen.has(id)) {
      continue;
    }
    seen.add(id);
    recipients.push({ id: person.id, token });
  }

  return recipients;
}

export function reminderPush(token: string, eventTitle: string): ExpoPushMessage {
  return {
    to: token,
    title: 'Ça commence bientôt',
    body: eventTitle,
    sound: 'default',
  };
}
