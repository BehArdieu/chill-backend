import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe = require('stripe');
import { PrismaService } from '../common/prisma/prisma.service';
import { sendExpoPush } from '../notifications/expo-push';
import { StripeWebhookService } from './stripe-webhook.service';
import { canEnrollParticipant, paidEnrollmentNotices, webhookSigningSecrets } from './stripe-webhook';

jest.mock('../notifications/expo-push', () => {
  const actual = jest.requireActual('../notifications/expo-push');
  return {
    ...actual,
    sendExpoPush: jest.fn().mockResolvedValue(undefined),
  };
});

const SECRET = 'whsec_unit_test_only';
const CONNECT_SECRET = 'whsec_connect_unit_test_only';

type Calls = {
  events: string[];
  updates: Array<Record<string, unknown>>;
  creates: Array<Record<string, unknown>>;
  deletes: Array<Record<string, unknown>>;
  connects: Array<Record<string, unknown>>;
  notices: Array<Record<string, unknown>>;
  deletedEvents: string[];
};

function config(values: Record<string, string | undefined>): ConfigService {
  return { get: (key: string) => values[key] } as ConfigService;
}

function memory(options: {
  locks?: unknown[];
  refs?: unknown[];
  existing?: { user_id: string } | null;
  count?: number;
} = {}) {
  const calls: Calls = {
    events: [],
    updates: [],
    creates: [],
    deletes: [],
    connects: [],
    notices: [],
    deletedEvents: [],
  };
  const prisma = {
    stripeEvent: {
      create: async ({ data }: { data: { id: string; type: string } }) => {
        if (calls.events.includes(data.id)) {
          const error = new Error('unique') as Error & { code: string };
          error.code = 'P2002';
          throw error;
        }
        calls.events.push(data.id);
        return data;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        calls.deletedEvents.push(where.id);
        calls.events = calls.events.filter((id) => id !== where.id);
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (sql.includes('max_participants')) {
        return options.locks ?? [];
      }
      return options.refs ?? [];
    },
    eventTicket: {
      update: async ({ data }: { data: Record<string, unknown> }) => {
        calls.updates.push(data);
        return { id: 'ticket' };
      },
    },
    eventParticipant: {
      findUnique: async () => options.existing ?? null,
      count: async () => options.count ?? 0,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        calls.creates.push(data);
        return data;
      },
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        calls.deletes.push(where);
        return { count: 1 };
      },
    },
    stripeConnectAccount: {
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        calls.connects.push(data);
        return { count: 1 };
      },
    },
    notification: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        calls.notices.push(data);
        return data;
      },
    },
  };
  return { prisma: prisma as unknown as PrismaService, calls };
}

function signed(type: string, object: Record<string, unknown>, id = 'evt_unit', secret = SECRET) {
  const stripe = new Stripe('sk_webhook_verify_only');
  const payload = JSON.stringify({
    id,
    object: 'event',
    type,
    data: { object },
  });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret });
  return { raw: Buffer.from(payload), header };
}

const paidTicket = {
  ticket_id: 'ticket-1',
  event_id: 'event-1',
  user_id: 'user-1',
  status: 'pending',
  title: 'Pique-nique',
  max_participants: 10,
  created_by: 'creator-1',
  participant_username: 'lea',
  participant_first_name: 'Léa',
  participant_last_name: 'Martin',
  participant_token: 'ExponentPushToken[participant]',
  creator_token: 'ExponentPushToken[creator]',
};

describe('webhook Stripe', () => {
  beforeEach(() => {
    jest.mocked(sendExpoPush).mockReset().mockResolvedValue(undefined);
  });

  it('refuse le service sans STRIPE_WEBHOOK_SECRET', async () => {
    const { prisma } = memory();
    const service = new StripeWebhookService(config({}), prisma);
    await expect(service.receive(Buffer.from('{}'), 'sig')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('refuse une signature invalide', async () => {
    const { prisma, calls } = memory();
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    await expect(service.receive(Buffer.from('{}'), 't=1,v1=deadbeef')).rejects.toBeInstanceOf(BadRequestException);
    expect(calls.events).toEqual([]);
  });

  it('laisse le billet pending quand le paiement échoue', async () => {
    const { prisma, calls } = memory();
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    const event = signed('payment_intent.payment_failed', { id: 'pi_1', object: 'payment_intent' });
    await service.receive(event.raw, event.header);
    expect(calls.updates).toEqual([]);
    expect(calls.creates).toEqual([]);
    expect(calls.events).toEqual(['evt_unit']);
  });

  it('passe le billet en paid, inscrit et prévient les deux personnes', async () => {
    const { prisma, calls } = memory({ locks: [paidTicket] });
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    const event = signed('payment_intent.succeeded', {
      id: 'pi_1',
      object: 'payment_intent',
      metadata: { chill_ticket_id: 'ticket-1' },
    }, 'evt_paid');
    await service.receive(event.raw, event.header);

    expect(calls.updates).toEqual([
      expect.objectContaining({ status: 'paid', stripe_payment_intent_id: 'pi_1' }),
    ]);
    expect(calls.creates).toEqual([
      { event_id: 'event-1', user_id: 'user-1', status: 'going' },
    ]);
    expect(calls.notices.map((row) => row.type)).toEqual(['ticket_paid', 'event_join']);
    expect(calls.notices[0]).toEqual(expect.objectContaining({
      user_id: 'user-1',
      title: 'Inscription confirmée',
      content: 'Ton inscription à Pique-nique est confirmée',
      data: { event_id: 'event-1' },
    }));
    expect(jest.mocked(sendExpoPush)).toHaveBeenCalledTimes(2);
  });

  it('n’inscrit pas au-delà de la capacité, et le second envoi ne rejoue pas', async () => {
    const { prisma, calls } = memory({ locks: [paidTicket], count: 10 });
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    const event = signed('payment_intent.succeeded', {
      id: 'pi_1',
      object: 'payment_intent',
      metadata: { chill_ticket_id: 'ticket-1' },
    }, 'evt_full');
    await service.receive(event.raw, event.header);
    await service.receive(event.raw, event.header);

    expect(calls.updates).toHaveLength(1);
    expect(calls.creates).toEqual([]);
    expect(calls.notices).toEqual([]);
  });

  it('relâche l’événement si le billet est encore introuvable', async () => {
    const { prisma, calls } = memory({ locks: [] });
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    const event = signed('payment_intent.succeeded', {
      id: 'pi_missing',
      object: 'payment_intent',
      metadata: { chill_ticket_id: 'ticket-x' },
    }, 'evt_missing');
    await expect(service.receive(event.raw, event.header)).rejects.toThrow('Traitement du webhook Stripe impossible');
    expect(calls.deletedEvents).toEqual(['evt_missing']);
    expect(calls.events).toEqual([]);
  });

  it('rembourse le billet et retire la participation', async () => {
    const { prisma, calls } = memory({
      refs: [{
        ticket_id: 'ticket-1',
        event_id: 'event-1',
        user_id: 'user-1',
        status: 'paid',
      }],
    });
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    const event = signed('charge.refunded', {
      id: 'ch_1',
      object: 'charge',
      payment_intent: 'pi_1',
      refunds: { data: [{ id: 're_1' }] },
    }, 'evt_refund');
    await service.receive(event.raw, event.header);
    expect(calls.updates[0]).toEqual(expect.objectContaining({
      status: 'refunded',
      stripe_refund_id: 're_1',
    }));
    expect(calls.deletes).toEqual([{ event_id: 'event-1', user_id: 'user-1' }]);
  });

  it('accepte account.updated signé par le secret des comptes connectés', async () => {
    const { prisma, calls } = memory();
    const service = new StripeWebhookService(config({
      STRIPE_WEBHOOK_SECRET: SECRET,
      STRIPE_CONNECT_WEBHOOK_SECRET: CONNECT_SECRET,
    }), prisma);
    const event = signed('account.updated', {
      id: 'acct_1',
      object: 'account',
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    }, 'evt_connect', CONNECT_SECRET);
    await service.receive(event.raw, event.header);
    expect(calls.connects).toEqual([{
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    }]);
  });

  it('accepte encore le secret plateforme quand le secret Connect est aussi défini', async () => {
    const { prisma, calls } = memory();
    const service = new StripeWebhookService(config({
      STRIPE_WEBHOOK_SECRET: SECRET,
      STRIPE_CONNECT_WEBHOOK_SECRET: CONNECT_SECRET,
    }), prisma);
    const event = signed('payment_intent.payment_failed', {
      id: 'pi_1',
      object: 'payment_intent',
    }, 'evt_platform');
    await service.receive(event.raw, event.header);
    expect(calls.events).toEqual(['evt_platform']);
  });

  it('refuse le secret Connect s’il n’est pas configuré', async () => {
    const { prisma, calls } = memory();
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    const event = signed('account.updated', {
      id: 'acct_1',
      object: 'account',
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    }, 'evt_foreign', CONNECT_SECRET);
    await expect(service.receive(event.raw, event.header)).rejects.toBeInstanceOf(BadRequestException);
    expect(calls.events).toEqual([]);
  });

  it('accepte le webhook avec seulement le secret Connect', async () => {
    const { prisma, calls } = memory();
    const service = new StripeWebhookService(config({
      STRIPE_CONNECT_WEBHOOK_SECRET: `  ${CONNECT_SECRET}  `,
    }), prisma);
    const event = signed('account.updated', {
      id: 'acct_1',
      object: 'account',
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: true,
    }, 'evt_connect_only', CONNECT_SECRET);
    await service.receive(event.raw, event.header);
    expect(calls.connects).toEqual([{
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: true,
    }]);
  });

  it('mappe un account.updated v2 depuis stripe_transfers', async () => {
    const { prisma, calls } = memory();
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    const event = signed('account.updated', {
      id: 'acct_v2',
      object: 'v2.core.account',
      charges_enabled: false,
      configuration: {
        recipient: {
          capabilities: {
            stripe_balance: {
              stripe_transfers: { status: 'active' },
              payouts: { status: 'pending' },
            },
          },
        },
      },
      requirements: { entries: [] },
      identity: { id_number: 'ne-pas-stocker' },
    }, 'evt_v2_account');
    await service.receive(event.raw, event.header);
    expect(calls.connects).toEqual([{
      charges_enabled: true,
      payouts_enabled: false,
      details_submitted: true,
    }]);
  });

  it('met à jour les drapeaux Connect sans stocker le KYC', async () => {
    const { prisma, calls } = memory();
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    const event = signed('account.updated', {
      id: 'acct_1',
      object: 'account',
      charges_enabled: true,
      payouts_enabled: false,
      details_submitted: true,
      individual: { id_number: 'ne-pas-stocker' },
    }, 'evt_account');
    await service.receive(event.raw, event.header);
    expect(calls.connects).toEqual([{
      charges_enabled: true,
      payouts_enabled: false,
      details_submitted: true,
    }]);
  });

  it('n’échoue pas le webhook si le push Expo échoue', async () => {
    jest.mocked(sendExpoPush).mockRejectedValue(new Error('expo'));
    const { prisma, calls } = memory({ locks: [paidTicket] });
    const service = new StripeWebhookService(config({ STRIPE_WEBHOOK_SECRET: SECRET }), prisma);
    const event = signed('payment_intent.succeeded', {
      id: 'pi_1',
      object: 'payment_intent',
      metadata: { chill_ticket_id: 'ticket-1' },
    }, 'evt_push');
    await expect(service.receive(event.raw, event.header)).resolves.toBeUndefined();
    expect(calls.notices).toHaveLength(2);
    expect(calls.deletedEvents).toEqual([]);
  });
});

describe('secrets de signature', () => {
  it('garde le secret plateforme en premier et ignore le doublon ou le vide', () => {
    expect(webhookSigningSecrets({
      STRIPE_WEBHOOK_SECRET: ` ${SECRET} `,
      STRIPE_CONNECT_WEBHOOK_SECRET: SECRET,
    })).toEqual([SECRET]);
    expect(webhookSigningSecrets({
      STRIPE_WEBHOOK_SECRET: SECRET,
      STRIPE_CONNECT_WEBHOOK_SECRET: ` ${CONNECT_SECRET} `,
    })).toEqual([SECRET, CONNECT_SECRET]);
    expect(webhookSigningSecrets({})).toEqual([]);
  });
});

describe('règles du webhook', () => {
  it('respecte la capacité', () => {
    expect(canEnrollParticipant(false, 1, 2)).toBe(true);
    expect(canEnrollParticipant(false, 2, 2)).toBe(false);
    expect(canEnrollParticipant(true, 0, null)).toBe(false);
    expect(canEnrollParticipant(false, 4, null)).toBe(true);
  });

  it('prévient le participant et le créateur', () => {
    const notices = paidEnrollmentNotices({
      eventId: 'event-1',
      eventTitle: 'Pique-nique',
      participant: {
        id: 'user-1',
        username: 'lea',
        first_name: 'Léa',
        last_name: 'Martin',
        token: 'tok-p',
      },
      creator: { id: 'creator-1', token: 'tok-c' },
    });
    expect(notices.map((notice) => notice.inbox.title)).toEqual([
      'Inscription confirmée',
      'Nouvelle inscription',
    ]);
    expect(notices[1].inbox.body).toBe('Léa Martin a rejoint ton événement Pique-nique');
  });
});
