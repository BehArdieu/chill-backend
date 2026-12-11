import { ExpoPushMessage } from '../notifications/expo-push';

type PushPerson = { id: string; expo_push_token: string | null };

export function cancellationRecipients(input: {
  creatorId: string;
  participants: PushPerson[];
}): Array<{ id: string; token: string }> {
  const creatorId = input.creatorId.toLowerCase();
  const seen = new Set<string>();
  const recipients: Array<{ id: string; token: string }> = [];

  for (const person of input.participants) {
    const token = person.expo_push_token?.trim();
    const id = person.id.toLowerCase();
    if (!token || id === creatorId || seen.has(id)) {
      continue;
    }
    seen.add(id);
    recipients.push({ id: person.id, token });
  }

  return recipients;
}

export function cancellationPush(
  token: string,
  eventTitle: string,
  refund = false,
): ExpoPushMessage {
  return {
    to: token,
    title: 'Événement annulé',
    body: refund ? `${eventTitle}. Ton billet sera remboursé.` : eventTitle,
    sound: 'default',
  };
}
