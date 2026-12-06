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
