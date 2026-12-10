import { ExpoPushMessage } from '../notifications/expo-push';
import { participantName } from './event-capacity';

export function canAccessEventMessages(isCreator: boolean, isParticipant: boolean): boolean {
  return isCreator || isParticipant;
}

export function toEventMessage(message: {
  id: string;
  body: string;
  created_at: Date;
  author: { id: string; username: string; first_name: string; last_name: string } | null;
  author_id: string;
}) {
  return {
    id: message.id,
    body: message.body,
    created_at: message.created_at,
    author: {
      id: message.author?.id ?? message.author_id,
      name: message.author ? participantName(message.author) : 'Utilisateur',
    },
  };
}

type PushPerson = { id: string; expo_push_token: string | null };

export function messagePushRecipients(input: {
  authorId: string;
  creator: PushPerson;
  participants: PushPerson[];
}): Array<{ id: string; token: string }> {
  const authorId = input.authorId.toLowerCase();
  const seen = new Set<string>();
  const recipients: Array<{ id: string; token: string }> = [];

  for (const person of [input.creator, ...input.participants]) {
    const token = person.expo_push_token?.trim();
    const id = person.id.toLowerCase();
    if (!token || id === authorId || seen.has(id)) {
      continue;
    }
    seen.add(id);
    recipients.push({ id: person.id, token });
  }

  return recipients;
}

export function messagePush(token: string, authorName: string, eventTitle: string): ExpoPushMessage {
  return {
    to: token,
    title: 'Nouveau message',
    body: `${authorName} sur ${eventTitle}`,
    sound: 'default',
  };
}
