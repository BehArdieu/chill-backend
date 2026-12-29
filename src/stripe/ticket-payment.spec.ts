import { ConfigService } from '@nestjs/config';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import Stripe from 'stripe';
import { PrismaService } from '../common/prisma/prisma.service';
import { EventTicketsService } from '../events/event-tickets.service';
import { TicketRefundService } from '../events/ticket-refund.service';
import { StripePaymentApi } from './stripe-payment.api';
import { EVENT_ALREADY_STARTED } from '../events/event-past';
import { paymentRequired } from './ticket-payment.errors';
import {
  applicationFeeCents,
  canReusePaymentIntent,
  paymentSeatTaken,
} from './ticket-payment';

const eventId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const creatorId = '33333333-3333-4333-8333-333333333333';

function config(values: Record<string, string | undefined>) {
  return { get: (key: string) => values[key] } as ConfigService;
}

describe('calcul du billet', () => {
  it('prend 0 basis point si la variable est absente, et plafonne sous le montant', () => {
    expect(applicationFeeCents(1500, undefined)).toBe(0);
    expect(applicationFeeCents(1500, '  ')).toBe(0);
    expect(applicationFeeCents(1500, '500')).toBe(75);
    expect(applicationFeeCents(50, '10000')).toBe(49);
  });

  it('compte les pending et les paid, sauf le billet déjà ouvert du demandeur', () => {
    expect(paymentSeatTaken({ occupied: 2, maxParticipants: 2, hasOwnOpenTicket: false })).toBe(true);
    expect(paymentSeatTaken({ occupied: 2, maxParticipants: 2, hasOwnOpenTicket: true })).toBe(false);
    expect(paymentSeatTaken({ occupied: 9, maxParticipants: null, hasOwnOpenTicket: false })).toBe(false);
  });

  it('réutilise un PaymentIntent ouvert du même montant', () => {
    const ticket = { amount_cents: 1500, currency: 'EUR' };
    expect(canReusePaymentIntent({
      id: 'pi_1',
      status: 'requires_payment_method',
      amount: 1500,
      currency: 'eur',
      client_secret: 'pi_1_secret',
    }, ticket)).toBe('reuse');
    expect(canReusePaymentIntent({
      id: 'pi_1',
      status: 'succeeded',
      amount: 1500,
      currency: 'eur',
      client_secret: null,
    }, ticket)).toBe('already_paid');
    expect(canReusePaymentIntent({
      id: 'pi_1',
      status: 'canceled',
      amount: 1500,
      currency: 'eur',
      client_secret: null,
    }, ticket)).toBe('recreate');
  });

  it('répond 402 payment_required', () => {
    expect(paymentRequired().getStatus()).toBe(402);
    expect(paymentRequired().getResponse()).toEqual({
      success: false,
      code: 'payment_required',
      message: 'Cet événement est payant.',
    });
  });
});

describe('PaymentIntent d’un billet', () => {
  type StoredTicket = {
    id: string;
    event_id: string;
    user_id: string;
    status: string;
    amount_cents: number;
    currency: string;
    stripe_payment_intent_id: string | null;
  };

  function harness(options?: {
    configured?: boolean;
    price?: number;
    active?: boolean;
    charges?: boolean;
    max?: number | null;
    buyerIsCreator?: boolean;
    startDate?: Date;
    existing?: StoredTicket | null;
  }) {
    const tickets: StoredTicket[] = options?.existing ? [options.existing] : [];
    const calls = { customer: 0, intent: 0, ephemeral: 0, retrieve: 0 };
    let intentInput: { applicationFeeCents: number; destinationAccountId: string; idempotencyKey: string } | null = null;
    const event = {
      id: eventId,
      created_by: options?.buyerIsCreator ? userId : creatorId,
      is_active: options?.active !== false,
      price_cents: options?.price ?? 1500,
      currency: 'EUR',
      max_participants: options?.max === undefined ? 2 : options.max,
      start_date: options?.startDate ?? new Date(Date.now() + 60 * 60 * 1000),
    };
    const user = { stripe_customer_id: null as string | null, email: 'lea@chill.app' };
    const query = async (strings: TemplateStringsArray) => {
      const text = Array.from(strings).join(' ');
      if (text.includes('FROM "events"')) {
        return [event];
      }
      if (text.includes('FROM "users"')) {
        return [user];
      }
      if (text.includes('FROM "event_tickets"')) {
        return tickets.filter((ticket) => ticket.user_id === userId && ticket.event_id === eventId);
      }
      return [];
    };
    const ticketsApi = {
      findUnique: async () => tickets.find((ticket) => ticket.user_id === userId && ticket.event_id === eventId) ?? null,
      count: async () => tickets.filter((ticket) => ticket.status === 'pending' || ticket.status === 'paid').length,
      create: async ({ data }: { data: Omit<StoredTicket, 'id' | 'stripe_payment_intent_id'> & { stripe_payment_intent_id?: string | null } }) => {
        const row: StoredTicket = {
          id: 'ticket-1',
          stripe_payment_intent_id: null,
          ...data,
        };
        tickets.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: { stripe_payment_intent_id: string } }) => {
        const row = tickets.find((ticket) => ticket.id === where.id);
        if (row) {
          row.stripe_payment_intent_id = data.stripe_payment_intent_id;
        }
        return row;
      },
    };
    const tx = {
      $queryRaw: query,
      stripeConnectAccount: {
        findUnique: async () => (options?.charges === false
          ? { stripe_account_id: 'acct_creator', charges_enabled: false }
          : { stripe_account_id: 'acct_creator', charges_enabled: true }),
      },
      eventTicket: ticketsApi,
      user: {
        update: async ({ data }: { data: { stripe_customer_id: string } }) => {
          user.stripe_customer_id = data.stripe_customer_id;
          return { id: userId };
        },
      },
    };
    const prisma = {
      $queryRaw: query,
      $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      eventTicket: ticketsApi,
    };
    const payments = {
      isConfigured: () => options?.configured !== false,
      publishableKey: () => (options?.configured === false ? null : 'pk_test_unit'),
      applicationFeeBpsRaw: () => '500',
      createCustomer: async () => {
        calls.customer += 1;
        return 'cus_lea';
      },
      createPaymentIntent: async (input: { applicationFeeCents: number; destinationAccountId: string; idempotencyKey: string }) => {
        calls.intent += 1;
        intentInput = input;
        return { id: 'pi_1', client_secret: 'pi_1_secret' };
      },
      retrievePaymentIntent: async () => {
        calls.retrieve += 1;
        return {
          id: 'pi_1',
          status: 'requires_payment_method',
          amount: options?.price ?? 1500,
          currency: 'eur',
          client_secret: 'pi_1_secret',
        };
      },
      createEphemeralKey: async () => {
        calls.ephemeral += 1;
        return 'ek_secret';
      },
    };
    const service = new EventTicketsService(
      prisma as unknown as PrismaService,
      payments as unknown as StripePaymentApi,
      config({}),
      { recover: async () => undefined } as TicketRefundService,
    );
    return { service, calls, tickets, user, getIntentInput: () => intentInput };
  }

  it('crée le client, le billet pending et une destination charge', async () => {
    const { service, calls, tickets, user, getIntentInput } = harness();
    await expect(service.createPaymentIntent(eventId, userId)).resolves.toEqual({
      ticket_id: 'ticket-1',
      client_secret: 'pi_1_secret',
      ephemeral_key: 'ek_secret',
      customer_id: 'cus_lea',
      publishable_key: 'pk_test_unit',
      amount_cents: 1500,
      currency: 'EUR',
    });
    expect(calls.customer).toBe(1);
    expect(calls.intent).toBe(1);
    expect(getIntentInput()).toMatchObject({
      applicationFeeCents: 75,
      destinationAccountId: 'acct_creator',
    });
    expect(tickets[0].status).toBe('pending');
    expect(user.stripe_customer_id).toBe('cus_lea');

    await service.createPaymentIntent(eventId, userId);
    expect(calls.intent).toBe(1);
    expect(calls.retrieve).toBe(1);
    expect(calls.customer).toBe(1);
    expect(tickets).toHaveLength(1);
  });

  it('refuse sans clé, sous 50 centimes, au créateur, si annulé, déjà commencé, complet, déjà payé, ou sans charges', async () => {
    const missing = harness({ configured: false });
    await expect(missing.service.createPaymentIntent(eventId, userId)).rejects.toMatchObject({
      response: { message: 'Stripe non configuré' },
    });
    expect(missing.calls.intent).toBe(0);

    await expect(harness({ price: 40 }).service.createPaymentIntent(eventId, userId)).rejects.toMatchObject({
      response: { code: 'amount_below_minimum' },
    });
    await expect(harness({ price: 0 }).service.createPaymentIntent(eventId, userId)).rejects.toMatchObject({
      response: { code: 'event_is_free' },
    });
    await expect(harness({ buyerIsCreator: true }).service.createPaymentIntent(eventId, userId)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(harness({ active: false }).service.createPaymentIntent(eventId, userId)).rejects.toBeInstanceOf(ConflictException);
    const past = harness({ startDate: new Date(Date.now() - 1000) });
    await expect(past.service.createPaymentIntent(eventId, userId)).rejects.toMatchObject({
      message: EVENT_ALREADY_STARTED,
    });
    expect(past.calls.intent).toBe(0);
    expect(past.tickets).toHaveLength(0);
    await expect(harness({ max: 1, existing: {
      id: 'other',
      event_id: eventId,
      user_id: creatorId,
      status: 'pending',
      amount_cents: 1500,
      currency: 'EUR',
      stripe_payment_intent_id: 'pi_other',
    } }).service.createPaymentIntent(eventId, userId)).rejects.toMatchObject({
      message: 'Événement complet',
    });
    await expect(harness({ existing: {
      id: 'ticket-paid',
      event_id: eventId,
      user_id: userId,
      status: 'paid',
      amount_cents: 1500,
      currency: 'EUR',
      stripe_payment_intent_id: 'pi_paid',
    } }).service.createPaymentIntent(eventId, userId)).rejects.toMatchObject({
      response: { code: 'already_paid' },
    });
    await expect(harness({ charges: false }).service.createPaymentIntent(eventId, userId)).rejects.toMatchObject({
      response: { code: 'stripe_onboarding_required' },
    });
  });

  it('lit le billet ou répond 404', async () => {
    const { service } = harness({ existing: {
      id: 'ticket-1',
      event_id: eventId,
      user_id: userId,
      status: 'pending',
      amount_cents: 1500,
      currency: 'EUR',
      stripe_payment_intent_id: 'pi_1',
    } });
    await expect(service.getMine(eventId, userId)).resolves.toEqual({
      ticket_id: 'ticket-1',
      status: 'pending',
      amount_cents: 1500,
      currency: 'EUR',
      event: { image_url: null, video_url: null },
    });
    const empty = harness();
    await expect(empty.service.getMine(eventId, userId)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('client paiement', () => {
  class ProbeApi extends StripePaymentApi {
    builds = 0;

    protected createClient(): Stripe {
      this.builds += 1;
      return {} as Stripe;
    }
  }

  it('ne construit pas le SDK sans les deux clés', () => {
    const api = new ProbeApi(config({ STRIPE_SECRET_KEY: 'sk_test_unit' }));
    expect(api.isConfigured()).toBe(false);
    expect(api.builds).toBe(0);
    const ready = new ProbeApi(config({
      STRIPE_SECRET_KEY: 'sk_test_unit',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_unit',
    }));
    expect(ready.isConfigured()).toBe(true);
    expect(ready.builds).toBe(0);
  });
});
