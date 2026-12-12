import { joinConflict, participantName } from '../events/event-capacity';
import { ExpoPushMessage, creatorJoinPush } from '../notifications/expo-push';
import { INBOX_TYPES, InboxInput } from '../notifications/inbox';

export type PaidNotice = {
  inbox: InboxInput;
  push: ExpoPushMessage | null;
};

export type PaidParty = {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  token: string | null;
};

export function canEnrollParticipant(
  alreadyJoined: boolean,
  participantsCount: number,
  maxParticipants: number | null,
): boolean {
  if (alreadyJoined) {
    return false;
  }
  return joinConflict(false, participantsCount, maxParticipants) !== 'full';
}

export function webhookSigningSecrets(env: {
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_CONNECT_WEBHOOK_SECRET?: string;
}): string[] {
  const secrets: string[] = [];
  for (const value of [env.STRIPE_WEBHOOK_SECRET, env.STRIPE_CONNECT_WEBHOOK_SECRET]) {
    const secret = value?.trim();
    if (secret && !secrets.includes(secret)) {
      secrets.push(secret);
    }
  }
  return secrets;
}

export function stringField(source: unknown, key: string): string | null {
  if (!source || typeof source !== 'object') {
    return null;
  }
  const value = (source as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() ? value : null;
}

export function paymentIntentIdOf(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return stringField(value, 'id');
}

export function refundIdOf(charge: Record<string, unknown>): string | null {
  const refunds = charge.refunds;
  if (!refunds || typeof refunds !== 'object') {
    return null;
  }
  const data = (refunds as { data?: unknown }).data;
  if (!Array.isArray(data) || !data.length) {
    return null;
  }
  return stringField(data[0], 'id');
}

export function paidEnrollmentNotices(input: {
  eventId: string;
  eventTitle: string;
  participant: PaidParty;
  creator: { id: string; token: string | null } | null;
}): PaidNotice[] {
  const body = `Ton inscription à ${input.eventTitle} est confirmée`;
  const token = input.participant.token?.trim() || '';
  const notices: PaidNotice[] = [{
    inbox: {
      userId: input.participant.id,
      type: INBOX_TYPES.ticketPaid,
      title: 'Inscription confirmée',
      body,
      eventId: input.eventId,
    },
    push: token
      ? { to: token, title: 'Inscription confirmée', body, sound: 'default' }
      : null,
  }];

  if (!input.creator || input.creator.id.toLowerCase() === input.participant.id.toLowerCase()) {
    return notices;
  }

  const creatorBody = `${participantName(input.participant)} a rejoint ton événement ${input.eventTitle}`;
  notices.push({
    inbox: {
      userId: input.creator.id,
      type: INBOX_TYPES.join,
      title: 'Nouvelle inscription',
      body: creatorBody,
      eventId: input.eventId,
    },
    push: creatorJoinPush({
      creatorId: input.creator.id,
      creatorToken: input.creator.token,
      joinerId: input.participant.id,
      joiner: input.participant,
      eventTitle: input.eventTitle,
    }),
  });
  return notices;
}
