import { ServiceUnavailableException } from '@nestjs/common';
import { AccountDeletionService } from './account-deletion.service';
import { anonymizedUserData, isUpcomingEvent } from './account-deletion';

const userId = '22222222-2222-4222-8222-222222222222';
const now = new Date('2026-12-13T12:00:00Z');

describe('anonymizedUserData', () => {
  it('efface toute donnée personnelle et désactive le compte', () => {
    const data = anonymizedUserData(userId);

    expect(data.email).toBe('deleted-22222222222242228222222222222222@deleted.invalid');
    expect(data.username).toBe('deleted_2222222222224222');
    expect(data).toMatchObject({
      first_name: 'Utilisateur',
      last_name: 'supprimé',
      password: null,
      clerk_id: null,
      avatar_url: null,
      bio: null,
      location: null,
      birth_date: null,
      interests: [],
      passions: [],
      expo_push_token: null,
      is_verified: false,
      is_active: false,
    });
  });

  it('ne touche ni aux identifiants Stripe ni à l’identifiant interne', () => {
    const keys = Object.keys(anonymizedUserData(userId));

    expect(keys).not.toContain('id');
    expect(keys).not.toContain('stripe_customer_id');
  });
});

describe('isUpcomingEvent', () => {
  it('garde un événement non terminé, avec ou sans fin', () => {
    expect(isUpcomingEvent({ start_date: new Date('2026-12-20T18:00:00Z'), end_date: null }, now)).toBe(true);
    expect(
      isUpcomingEvent(
        { start_date: new Date('2026-12-13T10:00:00Z'), end_date: new Date('2026-12-13T23:00:00Z') },
        now,
      ),
    ).toBe(true);
  });

  it('écarte un événement terminé', () => {
    expect(isUpcomingEvent({ start_date: new Date('2026-12-01T18:00:00Z'), end_date: null }, now)).toBe(false);
    expect(
      isUpcomingEvent(
        { start_date: new Date('2026-12-12T10:00:00Z'), end_date: new Date('2026-12-12T23:00:00Z') },
        now,
      ),
    ).toBe(false);
  });
});

describe('AccountDeletionService', () => {
  const originalFetch = global.fetch;
  const originalSecret = process.env.CLERK_SECRET_KEY;

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalSecret === undefined) {
      delete process.env.CLERK_SECRET_KEY;
    } else {
      process.env.CLERK_SECRET_KEY = originalSecret;
    }
    jest.useRealTimers();
  });

  function build(options: {
    userRow?: { id: string; clerk_id: string | null } | null;
    events?: Array<{ id: string; start_date: Date; end_date: Date | null }>;
    pending?: Array<{ id: string; stripe_payment_intent_id: string }>;
    hasSecretKey?: boolean;
    cancelError?: { status: number };
  }) {
    const calls: string[] = [];
    const deleteMany = (name: string) =>
      jest.fn(async () => {
        calls.push(name);
        return { count: 1 };
      });
    const tx = {
      eventParticipant: { deleteMany: deleteMany('participants') },
      eventFavorite: { deleteMany: deleteMany('favorites') },
      eventPushReminder: { deleteMany: deleteMany('reminders') },
      eventMessage: { deleteMany: deleteMany('messages') },
      notification: { deleteMany: deleteMany('notifications') },
      communityMember: { deleteMany: deleteMany('community_members') },
      reaction: { deleteMany: deleteMany('reactions') },
      media: { deleteMany: deleteMany('media') },
      message: { deleteMany: deleteMany('private_messages') },
      post: { deleteMany: deleteMany('posts') },
      userBlock: { deleteMany: deleteMany('blocks') },
      user: {
        update: jest.fn(async () => {
          calls.push('anonymize');
          return { id: userId };
        }),
      },
    };
    const prisma = {
      user: {
        findUnique: jest.fn(async () =>
          options.userRow === undefined ? { id: userId, clerk_id: null } : options.userRow,
        ),
      },
      event: { findMany: jest.fn(async () => options.events ?? []) },
      eventTicket: {
        findMany: jest.fn(async () => options.pending ?? []),
        update: jest.fn(async () => {
          calls.push('ticket_voided');
          return { id: 'x' };
        }),
      },
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<void>) => fn(tx)),
    };
    const events = {
      cancel: jest.fn(async (id: string) => {
        calls.push(`cancel:${id}`);
        if (options.cancelError) {
          throw options.cancelError;
        }
        return { message: 'Événement annulé' };
      }),
    };
    const payments = {
      hasSecretKey: jest.fn(() => options.hasSecretKey ?? true),
      cancelOpenPaymentIntent: jest.fn(async (id: string) => {
        calls.push(`void:${id}`);
      }),
    };
    const service = new AccountDeletionService(prisma as never, events as never, payments as never);
    return { service, prisma, events, payments, tx, calls };
  }

  it('annule les événements à venir, ignore les passés, puis anonymise', async () => {
    jest.useFakeTimers().setSystemTime(now);
    const { service, events, calls, tx } = build({
      events: [
        { id: 'futur', start_date: new Date('2026-12-20T18:00:00Z'), end_date: null },
        { id: 'passe', start_date: new Date('2026-11-01T18:00:00Z'), end_date: null },
      ],
    });

    const result = await service.deleteAccount(userId);

    expect(events.cancel).toHaveBeenCalledTimes(1);
    expect(events.cancel).toHaveBeenCalledWith('futur', userId);
    expect(result).toEqual({ deleted: true, cancelled_events: 1, clerk_deleted: false });
    expect(calls[0]).toBe('cancel:futur');
    expect(calls[calls.length - 1]).toBe('anonymize');
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: userId },
        data: expect.objectContaining({
          is_active: false,
          clerk_id: null,
          password: null,
          expo_push_token: null,
        }),
      }),
    );
    expect(JSON.stringify(result)).not.toMatch(/sk_|clerk_id|password|token/i);
  });

  it('supprime les données personnelles mais jamais les billets ni les paiements', async () => {
    const { service, calls, tx } = build({});

    await service.deleteAccount(userId);

    expect(calls).toEqual(
      expect.arrayContaining([
        'participants',
        'favorites',
        'reminders',
        'messages',
        'notifications',
        'blocks',
        'anonymize',
      ]),
    );
    expect(tx.reaction.deleteMany).toHaveBeenCalledWith({
      where: { OR: [{ user_id: userId }, { post: { author_id: userId } }] },
    });
    expect(Object.keys(tx)).not.toContain('eventTicket');
    expect(Object.keys(tx)).not.toContain('stripeConnectAccount');
  });

  it('annule les PaymentIntent en attente avant la transaction', async () => {
    const { service, calls, prisma } = build({
      pending: [{ id: 'ticket-1', stripe_payment_intent_id: 'pi_1' }],
    });

    await service.deleteAccount(userId);

    expect(calls.indexOf('void:pi_1')).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf('void:pi_1')).toBeLessThan(calls.indexOf('anonymize'));
    expect(prisma.eventTicket.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'ticket-1' } }),
    );
  });

  it('refuse avec 503, sans rien effacer, si Stripe est injoignable avec un paiement en attente', async () => {
    const { service, tx, prisma } = build({
      pending: [{ id: 'ticket-1', stripe_payment_intent_id: 'pi_1' }],
      hasSecretKey: false,
    });

    await expect(service.deleteAccount(userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('ignore un événement déjà annulé (409) mais remonte les autres erreurs', async () => {
    jest.useFakeTimers().setSystemTime(now);
    const events = [{ id: 'futur', start_date: new Date('2026-12-20T18:00:00Z'), end_date: null }];

    const conflict = build({ events, cancelError: { status: 409 } });
    await expect(conflict.service.deleteAccount(userId)).resolves.toMatchObject({ cancelled_events: 0 });

    const boom = build({ events, cancelError: { status: 500 } });
    await expect(boom.service.deleteAccount(userId)).rejects.toEqual({ status: 500 });
    expect(boom.tx.user.update).not.toHaveBeenCalled();
  });

  it('supprime le compte Clerk quand la clé est configurée', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_x';
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200 }));
    global.fetch = fetchMock as never;
    const { service } = build({ userRow: { id: userId, clerk_id: 'user_abc' } });

    const result = await service.deleteAccount(userId);

    expect(result.clerk_deleted).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.clerk.com/v1/users/user_abc',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('refuse avec 503, sans anonymiser, si Clerk est injoignable', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_x';
    global.fetch = jest.fn(async () => {
      throw new Error('réseau');
    }) as never;
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { service, prisma, tx } = build({ userRow: { id: userId, clerk_id: 'user_abc' } });

    await expect(service.deleteAccount(userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('refuse avec 503 si le compte Clerk ne peut pas être supprimé faute de clé', async () => {
    delete process.env.CLERK_SECRET_KEY;
    const { service, prisma } = build({ userRow: { id: userId, clerk_id: 'user_abc' } });

    await expect(service.deleteAccount(userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('accepte un compte Clerk déjà supprimé (404)', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_x';
    global.fetch = jest.fn(async () => ({ ok: false, status: 404 })) as never;
    const { service } = build({ userRow: { id: userId, clerk_id: 'user_abc' } });

    await expect(service.deleteAccount(userId)).resolves.toMatchObject({
      deleted: true,
      clerk_deleted: true,
    });
  });

  it('répond deleted sans rien faire si le profil n’existe plus', async () => {
    const { service, prisma } = build({ userRow: null });

    await expect(service.deleteAccount(userId)).resolves.toEqual({
      deleted: true,
      cancelled_events: 0,
      clerk_deleted: false,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
