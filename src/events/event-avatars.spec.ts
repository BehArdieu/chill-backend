import { EventsService } from './events.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { StripeConnectService } from '../stripe/stripe-connect.service';
import { TicketRefundService } from './ticket-refund.service';
import { ClerkAvatarService } from '../users/clerk-avatar.service';

const eventId = '11111111-1111-4111-8111-111111111111';
const organizerId = '33333333-3333-4333-8333-333333333333';
const guestId = '22222222-2222-4222-8222-222222222222';
const plainId = '44444444-4444-4444-8444-444444444444';
const eventPhoto = 'https://cdn.example.com/events/a/photo.jpg';
const organizerPhoto = 'https://img.clerk.com/ada.png';
const guestPhoto = 'https://img.clerk.com/gus.png';

function harness() {
  const rememberAll = jest.fn(async (users: Array<{ id: string; clerk_id?: string | null }>) => {
    const avatars = new Map<string, string | null>();
    for (const user of users) {
      if (user.clerk_id === 'user_org') {
        avatars.set(user.id, organizerPhoto);
      } else if (user.clerk_id === 'user_guest') {
        avatars.set(user.id, guestPhoto);
      } else {
        avatars.set(user.id, null);
      }
    }
    return avatars;
  });

  const organizer = {
    id: organizerId,
    username: 'ada',
    first_name: 'Ada',
    last_name: 'Lovelace',
    avatar_url: null,
    clerk_id: 'user_org',
  };
  const guest = {
    id: guestId,
    username: 'gus',
    first_name: 'Gus',
    last_name: 'Guest',
    avatar_url: null,
    clerk_id: 'user_guest',
  };
  const plain = {
    id: plainId,
    username: 'pat',
    first_name: 'Pat',
    last_name: 'Plain',
    avatar_url: null,
    clerk_id: 'user_plain',
  };
  const event = {
    id: eventId,
    image_url: eventPhoto,
    is_active: true,
    max_participants: 10,
    created_by_user: organizer,
    _count: { participants: 2 },
    participants: [{ user: guest }, { user: plain }],
  };
  const prisma = {
    event: {
      findMany: async () => [event],
      findUnique: async () => event,
    },
    eventParticipant: {
      findMany: async () => [{ id: 'part-1', status: 'going', user: guest }],
    },
  };

  const service = new EventsService(
    prisma as unknown as PrismaService,
    {} as StripeConnectService,
    {} as TicketRefundService,
    { rememberAll } as unknown as ClerkAvatarService,
  );

  return { service, rememberAll };
}

describe('avatars des utilisateurs sur un événement', () => {
  it('expose la photo de l’organisateur, pas celle de l’événement', async () => {
    const { service, rememberAll } = harness();

    const [listed] = await service.findAll();

    expect(listed.image_url).toBe(eventPhoto);
    expect(listed.created_by_user).toEqual({
      id: organizerId,
      username: 'ada',
      first_name: 'Ada',
      last_name: 'Lovelace',
      avatar_url: organizerPhoto,
    });
    expect(rememberAll).toHaveBeenCalledWith([
      expect.objectContaining({ id: organizerId, clerk_id: 'user_org', avatar_url: null }),
    ]);
    expect(JSON.stringify(rememberAll.mock.calls)).not.toContain(eventPhoto);
  });

  it('expose la photo de chaque inscrit et laisse null sans photo Clerk', async () => {
    const { service } = harness();

    const detail = await service.findOne(eventId);

    expect(detail.image_url).toBe(eventPhoto);
    expect(detail.created_by_user.avatar_url).toBe(organizerPhoto);
    expect(detail.created_by_user.clerk_id).toBeUndefined();
    expect(detail.participants).toEqual([
      { id: guestId, name: 'Gus Guest', avatar_url: guestPhoto },
      { id: plainId, name: 'Pat Plain', avatar_url: null },
    ]);
  });

  it('résout user.avatar_url dans la liste des inscrits', async () => {
    const { service } = harness();

    const [participant] = await service.getParticipants(eventId);

    expect(participant.user).toEqual({
      id: guestId,
      username: 'gus',
      first_name: 'Gus',
      last_name: 'Guest',
      avatar_url: guestPhoto,
    });
  });
});
