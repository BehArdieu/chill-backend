import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { PrismaService } from '../common/prisma/prisma.service';
import { StripePaymentApi } from '../stripe/stripe-payment.api';
import {
  destinationRefundFlags,
  paymentIntentAlreadyCanceled,
  ticketRefundIdempotencyKey,
  ticketVoidIdempotencyKey,
} from '../stripe/ticket-refund';
import { EventsService } from './events.service';
import { EventTicketsService } from './event-tickets.service';
import { TicketRefundService } from './ticket-refund.service';
import { StripeConnectService } from '../stripe/stripe-connect.service';

jest.mock('../notifications/expo-push', () => {
  const actual = jest.requireActual('../notifications/expo-push');
  return { ...actual, sendExpoPush: jest.fn().mockResolvedValue(undefined) };
});

const eventId = '11111111-1111-4111-8111-111111111111';
const creatorId = '33333333-3333-4333-8333-333333333333';
const userId = '22222222-2222-4222-8222-222222222222';

function config(values: Record<string, string | undefined>): ConfigService {
  return { get: (key: string) => values[key] } as ConfigService;
}

type Row = {
  ticket_id: string;
  status: string;
  stripe_payment_intent_id: string | null;
  stripe_refund_id: string | null;
  intent_voided_at: Date | null;
};

function dueTickets(rows: Row[]) {
  const state = { rows, refunds: [] as Array<{ paymentIntentId: string; idempotencyKey: string }>, cancels: [] as Array<{ id: string; key: string }>, updates: [] as Array<Record<string, unknown>> };
  const prisma = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (!sql.includes('stripe_refund_id')) {
        return [];
      }
      return state.rows
        .filter((row) => row.stripe_payment_intent_id)
        .filter((row) => (row.status === 'paid' && !row.stripe_refund_id) || (row.status === 'pending' && !row.intent_voided_at))
        .map((row) => ({
          ticket_id: row.ticket_id,
          status: row.status,
          stripe_payment_intent_id: row.stripe_payment_intent_id,
        }));
    },
    eventTicket: {
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.rows.find((item) => item.ticket_id === where.id);
        if (row && typeof data.stripe_refund_id === 'string') {
          row.stripe_refund_id = data.stripe_refund_id;
        }
        if (row && data.intent_voided_at instanceof Date) {
          row.intent_voided_at = data.intent_voided_at;
        }
        state.updates.push(data);
        return { id: where.id };
      },
    },
  };
  return { state, prisma: prisma as unknown as PrismaService };
}

function payments(options?: { failRefund?: boolean; secret?: boolean }) {
  const calls = dueCalls();
  const api = {
    hasSecretKey: () => options?.secret !== false,
    refundDestinationCharge: async (input: { paymentIntentId: string; idempotencyKey: string }) => {
      calls.refunds.push(input);
      if (options?.failRefund) {
        throw new Error('stripe down');
      }
      return 're_1';
    },
    cancelOpenPaymentIntent: async (id: string, key: string) => {
      calls.cancels.push({ id, key });
    },
  };
  return { api: api as unknown as StripePaymentApi, calls };
}

function dueCalls() {
  return {
    refunds: [] as Array<{ paymentIntentId: string; idempotencyKey: string }>,
    cancels: [] as Array<{ id: string; key: string }>,
  };
}

describe('paramètres de remboursement', () => {
  it('inverse le transfert et rend la commission seulement si elle existe', () => {
    expect(destinationRefundFlags(75)).toEqual({
      reverse_transfer: true,
      refund_application_fee: true,
    });
    expect(destinationRefundFlags(0)).toEqual({ reverse_transfer: true });
    expect(destinationRefundFlags(null)).toEqual({ reverse_transfer: true });
  });

  it('reconnaît un PaymentIntent déjà annulé', () => {
    expect(paymentIntentAlreadyCanceled({
      code: 'payment_intent_unexpected_state',
      payment_intent: { status: 'canceled' },
    })).toBe(true);
    expect(paymentIntentAlreadyCanceled({
      code: 'payment_intent_unexpected_state',
      payment_intent: { status: 'succeeded' },
    })).toBe(false);
  });

  it('fige la clé d’idempotence sur le billet', () => {
    expect(ticketRefundIdempotencyKey('ticket-1')).toBe('ticket_refund_ticket-1');
    expect(ticketVoidIdempotencyKey('ticket-1')).toBe('ticket_void_ticket-1');
  });
});

describe('reprise des billets d’un événement annulé', () => {
  it('demande le remboursement une fois et laisse le statut au webhook', async () => {
    const { state, prisma } = dueTickets([{
      ticket_id: 'ticket-1',
      status: 'paid',
      stripe_payment_intent_id: 'pi_1',
      stripe_refund_id: null,
      intent_voided_at: null,
    }]);
    const { api, calls } = payments();
    const service = new TicketRefundService(prisma, api);
    await service.recover();
    await service.recover();

    expect(calls.refunds).toEqual([{
      paymentIntentId: 'pi_1',
      idempotencyKey: 'ticket_refund_ticket-1',
    }]);
    expect(state.rows[0].status).toBe('paid');
    expect(state.rows[0].stripe_refund_id).toBe('re_1');
    expect(state.updates[0]).toEqual({ stripe_refund_id: 're_1' });
  });

  it('réessaie si Stripe a échoué et n’a pas laissé d’identifiant', async () => {
    const { prisma } = dueTickets([{
      ticket_id: 'ticket-1',
      status: 'paid',
      stripe_payment_intent_id: 'pi_1',
      stripe_refund_id: null,
      intent_voided_at: null,
    }]);
    const { api, calls } = payments({ failRefund: true });
    const service = new TicketRefundService(prisma, api);
    await service.recover();
    await service.recover();
    expect(calls.refunds).toHaveLength(2);
  });

  it('annule le PaymentIntent pending et ne le redemande pas', async () => {
    const { state, prisma } = dueTickets([{
      ticket_id: 'ticket-1',
      status: 'pending',
      stripe_payment_intent_id: 'pi_open',
      stripe_refund_id: null,
      intent_voided_at: null,
    }]);
    const { api, calls } = payments();
    const service = new TicketRefundService(prisma, api);
    await service.recover();
    await service.recover();
    expect(calls.cancels).toEqual([{ id: 'pi_open', key: 'ticket_void_ticket-1' }]);
    expect(state.rows[0].status).toBe('pending');
    expect(state.rows[0].intent_voided_at).toEqual(expect.any(Date));
  });

  it('ne parle pas à Stripe sans clé secrète', async () => {
    const { prisma } = dueTickets([{
      ticket_id: 'ticket-1',
      status: 'paid',
      stripe_payment_intent_id: 'pi_1',
      stripe_refund_id: null,
      intent_voided_at: null,
    }]);
    const { api, calls } = payments({ secret: false });
    const service = new TicketRefundService(prisma, api);
    await service.recover();
    expect(calls.refunds).toEqual([]);
  });
});

describe('annulation HTTP', () => {
  function eventsPrisma(priceCents: number) {
    const notices: Array<Record<string, unknown>> = [];
    const prisma = {
      event: {
        findUnique: async ({ select }: { select?: { title?: boolean } }) => {
          if (!select?.title) {
            return { created_by: creatorId };
          }
          return {
            title: 'Pique-nique',
            created_by: creatorId,
            is_active: true,
            price_cents: priceCents,
          };
        },
        updateMany: async () => ({ count: 1 }),
      },
      eventParticipant: {
        findMany: async () => [{ user: { id: userId, expo_push_token: 'ExponentPushToken[lea]' } }],
        findUnique: async () => ({ user_id: userId }),
        delete: async () => ({ user_id: userId }),
      },
      notification: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          notices.push(data);
        },
      },
    };
    return { prisma: prisma as unknown as PrismaService, notices };
  }

  it('répond avant la fin de Stripe et mentionne le remboursement', async () => {
    const { prisma, notices } = eventsPrisma(1500);
    let started = false;
    const refunds = {
      recover: () => {
        started = true;
        return new Promise<void>(() => undefined);
      },
    };
    const service = new EventsService(
      prisma,
      {} as StripeConnectService,
      refunds as unknown as TicketRefundService,
    );
    const result = await Promise.race([
      service.cancel(eventId, creatorId),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('réponse bloquée')), 400)),
    ]);
    expect(result).toEqual({ message: 'Événement annulé' });
    expect(started).toBe(true);
    expect(notices[0]).toEqual(expect.objectContaining({
      type: 'event_cancelled',
      content: 'Pique-nique. Ton billet sera remboursé.',
      user_id: userId,
    }));
  });

  it('garde le texte actuel pour un événement gratuit', async () => {
    const { prisma, notices } = eventsPrisma(0);
    const refunds = { recover: async () => undefined };
    const service = new EventsService(
      prisma,
      {} as StripeConnectService,
      refunds as unknown as TicketRefundService,
    );
    await service.cancel(eventId, creatorId);
    expect(notices[0]).toEqual(expect.objectContaining({ content: 'Pique-nique' }));
  });

  it('ne rembourse pas un participant qui se désiste', async () => {
    const { prisma } = eventsPrisma(1500);
    const refunds = { recover: jest.fn(async () => undefined) };
    const service = new EventsService(
      prisma,
      {} as StripeConnectService,
      refunds as unknown as TicketRefundService,
    );
    await expect(service.leave(eventId, userId)).resolves.toEqual({
      message: 'Vous ne participez plus à cet événement',
    });
    expect(refunds.recover).not.toHaveBeenCalled();
  });
});

describe('lecture du billet', () => {
  it('relance la reprise sans attendre Stripe', async () => {
    let started = false;
    const refunds = {
      recover: () => {
        started = true;
        return new Promise<void>(() => undefined);
      },
    };
    const prisma = {
      $queryRaw: async () => [{
        id: 'ticket-1',
        status: 'paid',
        amount_cents: 1500,
        currency: 'EUR',
        start_date: new Date('2026-12-11T16:00:00.000Z'),
        end_date: new Date('2026-12-11T20:00:00.000Z'),
        is_active: false,
        stripe_refund_id: null,
        stripe_payment_intent_id: 'pi_1',
        intent_voided_at: null,
      }],
    };
    const service = new EventTicketsService(
      prisma as unknown as PrismaService,
      {} as StripePaymentApi,
      config({ TICKET_QR_SECRET: 'qr-unit-secret-not-real' }),
      refunds as unknown as TicketRefundService,
    );
    const ticket = await Promise.race([
      service.getMine(eventId, userId),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('lecture bloquée')), 400)),
    ]);
    expect(started).toBe(true);
    expect(ticket).toEqual(expect.objectContaining({
      ticket_id: 'ticket-1',
      status: 'paid',
      qr_token: expect.any(String),
    }));
  });
});

describe('client Stripe de remboursement', () => {
  class ProbeApi extends StripePaymentApi {
    fake: {
      paymentIntents: {
        retrieve: (id: string) => Promise<{ application_fee_amount: number | null }>;
        cancel: (id: string, params: unknown, options: unknown) => Promise<unknown>;
      };
      refunds: {
        create: (params: unknown, options: unknown) => Promise<{ id: string }>;
      };
    } = {
      paymentIntents: {
        retrieve: async () => ({ application_fee_amount: 0 }),
        cancel: async () => ({ status: 'canceled' }),
      },
      refunds: { create: async () => ({ id: 're_1' }) },
    };

    protected createClient(): Stripe {
      return this.fake as unknown as Stripe;
    }
  }

  function api() {
    return new ProbeApi(config({
      STRIPE_SECRET_KEY: 'sk_test_unit',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_unit',
    }));
  }

  it('envoie reverse_transfer et refund_application_fee quand une commission existe', async () => {
    const client = api();
    const created: Array<{ params: Record<string, unknown>; options: unknown }> = [];
    client.fake.paymentIntents.retrieve = async () => ({ application_fee_amount: 75 });
    client.fake.refunds.create = async (params, options) => {
      created.push({ params: params as Record<string, unknown>, options });
      return { id: 're_fee' };
    };
    await expect(client.refundDestinationCharge({
      paymentIntentId: 'pi_1',
      idempotencyKey: 'ticket_refund_ticket-1',
    })).resolves.toBe('re_fee');
    expect(created[0].params).toEqual(expect.objectContaining({
      payment_intent: 'pi_1',
      reverse_transfer: true,
      refund_application_fee: true,
      reason: 'requested_by_customer',
    }));
    expect(created[0].options).toEqual({ idempotencyKey: 'ticket_refund_ticket-1' });
  });

  it('omet refund_application_fee s’il n’y a pas eu de commission', async () => {
    const client = api();
    const created: Array<Record<string, unknown>> = [];
    client.fake.refunds.create = async (params) => {
      created.push(params as Record<string, unknown>);
      return { id: 're_free' };
    };
    await client.refundDestinationCharge({ paymentIntentId: 'pi_1', idempotencyKey: 'k' });
    expect(created[0].reverse_transfer).toBe(true);
    expect(created[0].refund_application_fee).toBeUndefined();
  });

  it('traite un PaymentIntent déjà annulé comme un succès', async () => {
    const client = api();
    client.fake.paymentIntents.cancel = async () => {
      throw {
        code: 'payment_intent_unexpected_state',
        payment_intent: { status: 'canceled' },
      };
    };
    await expect(client.cancelOpenPaymentIntent('pi_1', 'ticket_void_ticket-1')).resolves.toBeUndefined();
  });

  it('relance plus tard si le PaymentIntent a déjà été payé', async () => {
    const client = api();
    client.fake.paymentIntents.cancel = async () => {
      throw {
        code: 'payment_intent_unexpected_state',
        payment_intent: { status: 'succeeded' },
      };
    };
    await expect(client.cancelOpenPaymentIntent('pi_1', 'k')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
