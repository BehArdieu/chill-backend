import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { EventsService } from './events.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { StripeConnectService } from '../stripe/stripe-connect.service';
import { TicketRefundService } from './ticket-refund.service';

const eventId = '11111111-1111-4111-8111-111111111111';
const creatorId = '33333333-3333-4333-8333-333333333333';
const otherId = '22222222-2222-4222-8222-222222222222';
const photo = 'https://cdn.example.com/events/a/photo.jpg';

function harness(row: { created_by: string; is_active: boolean } | null = { created_by: creatorId, is_active: true }) {
  const updates: Array<Record<string, unknown>> = [];
  const created: Array<Record<string, unknown>> = [];
  const detail = {
    id: eventId,
    image_url: photo,
    video_url: null,
    max_participants: 10,
    is_active: true,
    _count: { participants: 0 },
    participants: [],
  };
  const tx = {
    $queryRaw: async () => (row ? [{ id: eventId, price_cents: 0, currency: 'EUR', ...row }] : []),
    eventParticipant: { count: async () => 0 },
    event: {
      update: async (args: { data: Record<string, unknown> }) => {
        updates.push(args.data);
        return { id: eventId };
      },
    },
  };
  const prisma = {
    $transaction: async (fn: (client: typeof tx) => unknown) => fn(tx),
    $queryRaw: async () => [],
    userBlock: { findMany: async () => [] },
    event: {
      findUnique: async () => detail,
      create: async (args: { data: Record<string, unknown> }) => {
        created.push(args.data);
        return { ...detail, ...args.data, _count: { participants: 0 } };
      },
    },
  };
  const service = new EventsService(
    prisma as unknown as PrismaService,
    { chargesEnabled: async () => true } as unknown as StripeConnectService,
    {} as TicketRefundService,
  );
  return { service, updates, created };
}

describe('média d’un évènement', () => {
  it('enregistre image_url et video_url à la création, null sinon', async () => {
    const { service, created } = harness();
    const base = { title: 'Expo', passion: 'art', start_date: '2026-12-20T18:00:00.000Z', max_participants: 5 };

    const withMedia = await service.create({ ...base, image_url: photo, video_url: 'https://cdn.example.com/v.mp4' }, creatorId);
    await service.create(base, creatorId);

    expect(created[0]).toMatchObject({ image_url: photo, video_url: 'https://cdn.example.com/v.mp4' });
    expect(created[1]).toMatchObject({ image_url: null, video_url: null });
    expect(withMedia.image_url).toBe(photo);
  });

  it('laisse le créateur changer ou retirer l’image', async () => {
    const { service, updates } = harness();

    const detail = await service.updateByCreator(eventId, creatorId, { image_url: photo });
    await service.updateByCreator(eventId, creatorId, { image_url: null, video_url: null });

    expect(updates[0]).toEqual({ image_url: photo });
    expect(updates[1]).toEqual({ image_url: null, video_url: null });
    expect(detail.image_url).toBe(photo);
  });

  it('refuse un autre utilisateur sans rien écrire, et un évènement absent ou annulé', async () => {
    const { service, updates } = harness();
    await expect(service.updateByCreator(eventId, otherId, { image_url: photo })).rejects.toBeInstanceOf(ForbiddenException);
    expect(updates).toHaveLength(0);

    await expect(harness(null).service.updateByCreator(eventId, creatorId, { image_url: photo })).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      harness({ created_by: creatorId, is_active: false }).service.updateByCreator(eventId, creatorId, { image_url: photo }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuse un PATCH sans aucun champ modifiable', async () => {
    await expect(harness().service.updateByCreator(eventId, creatorId, {})).rejects.toBeInstanceOf(BadRequestException);
  });
});
