import { participantName } from '../events/event-capacity';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

const PUSH_TIMEOUT_MS = 5000;

export type ExpoPushMessage = {
  to: string;
  title: string;
  body: string;
  sound: 'default';
};

export function creatorJoinPush(input: {
  creatorId: string;
  creatorToken: string | null;
  joinerId: string;
  joiner: { username: string; first_name: string; last_name: string };
  eventTitle: string;
}): ExpoPushMessage | null {
  const token = input.creatorToken?.trim();
  if (!token) {
    return null;
  }
  if (input.creatorId.toLowerCase() === input.joinerId.toLowerCase()) {
    return null;
  }

  return {
    to: token,
    title: 'Nouvelle inscription',
    body: `${participantName(input.joiner)} a rejoint ton événement ${input.eventTitle}`,
    sound: 'default',
  };
}

export async function sendExpoPush(
  message: ExpoPushMessage,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchImpl(EXPO_PUSH_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Accept-Encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Expo Push HTTP ${response.status}`);
  }

  const payload = (await response.json()) as {
    data?: { status?: string } | Array<{ status?: string }>;
  };
  const tickets = Array.isArray(payload.data) ? payload.data : payload.data ? [payload.data] : [];
  if (tickets.some((ticket) => ticket.status === 'error')) {
    throw new Error('Expo Push ticket error');
  }
}
