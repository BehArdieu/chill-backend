import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { StripeConnectService } from '../stripe/stripe-connect.service';
import { EVENT_ALREADY_STARTED } from './event-past';
import { EventsService } from './events.service';
import { TicketRefundService } from './ticket-refund.service';

const eventId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const creatorId = '33333333-3333-4333-8333-333333333333';

describe('inscription à un événement', () => {
  function harness(options?: {
    startDate?: Date;
    active?: boolean;
    price?: number;
    buyerIsCreator?: boolean;
    alreadyJoined?: boolean;
    participants?: number;
    max?: number | null;
  }) {
    const created: Array<{ event_id: string; user_id: string; status: string }> = [];
    const event = {
      id: eventId,
      created_by: options?.buyerIsCreator ? userId : creatorId,
      max_participants: options?.max === undefined ? 8 : options.max,
      is_active: options?.active !== false,
      price_cents: options?.price ?? 0,
      start_date: options?.startDate ?? new Date(Date.now() + 60 * 60 * 1000),
    };
    const tx = {
      $queryRaw: async () => [event],
      eventParticipant: {
        findUnique: async () => (options?.alreadyJoined ? { event_id: eventId, user_id: userId } : null),
        count: async () => options?.participants ?? 1,
        create: async ({ data }: { data: { event_id: string; user_id: string; status: string } }) => {
          created.push(data);
          return data;
        },
      },
    };
    const prisma = {
      $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      userBlock: { findMany: async () => [] },
      event: {
        findUnique: async () => ({
          title: 'Pique-nique',
          created_by: creatorId,
          created_by_user: { expo_push_token: null },
        }),
      },
      user: {
        findUnique: async () => ({ username: 'lea', first_name: 'Léa', last_name: 'Martin' }),
      },
    };
    const service = new EventsService(
      prisma as unknown as PrismaService,
      {} as StripeConnectService,
      { recover: async () => undefined } as TicketRefundService,
    );
    return { service, created };
  }

  it('inscrit un participant tant que l’événement n’a pas commencé', async () => {
    const { service, created } = harness();
    await expect(service.join(eventId, userId)).resolves.toEqual({
      message: 'Vous participez maintenant à cet événement',
    });
    expect(created).toEqual([{ event_id: eventId, user_id: userId, status: 'going' }]);
  });

  it('refuse l’inscription si start_date est passée', async () => {
    const { service, created } = harness({ startDate: new Date(Date.now() - 1000) });
    await expect(service.join(eventId, userId)).rejects.toMatchObject({
      message: EVENT_ALREADY_STARTED,
    });
    await expect(service.join(eventId, userId)).rejects.toBeInstanceOf(ConflictException);
    expect(created).toHaveLength(0);
  });

  it('garde les refus déjà en place : créateur, annulé, payant', async () => {
    await expect(harness({ buyerIsCreator: true }).service.join(eventId, userId)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(harness({ active: false }).service.join(eventId, userId)).rejects.toMatchObject({
      message: 'Événement annulé',
    });
    await expect(harness({ price: 1500 }).service.join(eventId, userId)).rejects.toMatchObject({
      response: { code: 'payment_required' },
    });
  });
});
