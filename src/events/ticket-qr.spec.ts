import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../common/prisma/prisma.service';
import { EventTicketsService } from './event-tickets.service';
import { TicketRefundService } from './ticket-refund.service';
import { StripePaymentApi } from '../stripe/stripe-payment.api';
import { qrExpirySeconds, readTicketQr, signTicketQr, ticketQrExpiresAt } from './ticket-qr';

const SECRET = 'qr-unit-secret-not-real';
const eventId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const creatorId = '33333333-3333-4333-8333-333333333333';

function config(values: Record<string, string | undefined>): ConfigService {
  return { get: (key: string) => values[key] } as ConfigService;
}

type ScanTicket = {
  id: string;
  status: string;
  checked_in_at: Date | null;
  user_id: string;
  username: string;
  first_name: string;
  last_name: string;
  start_date: Date;
  end_date: Date | null;
  amount_cents: number;
  currency: string;
};

function harness(options?: {
  secret?: string | null;
  event?: { id: string; created_by: string | null } | null;
  ticket?: ScanTicket | null;
  stampFails?: boolean;
}) {
  const state = {
    event: options?.event === undefined
      ? { id: eventId, created_by: creatorId }
      : options.event,
    ticket: options?.ticket === undefined ? paidTicket() : options.ticket,
    updates: 0,
  };
  const prisma = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (sql.includes('UPDATE')) {
        state.updates += 1;
        if (options?.stampFails || !state.ticket || state.ticket.checked_in_at || state.ticket.status !== 'paid') {
          return [];
        }
        state.ticket.checked_in_at = new Date('2026-12-11T18:00:00.000Z');
        return [{ checked_in_at: state.ticket.checked_in_at }];
      }
      if (sql.includes('SELECT "checked_in_at"')) {
        return state.ticket ? [{ checked_in_at: state.ticket.checked_in_at }] : [];
      }
      if (sql.includes('JOIN "users"')) {
        return state.ticket ? [state.ticket] : [];
      }
      if (sql.includes('FROM "events"')) {
        return state.event ? [state.event] : [];
      }
      if (sql.includes('FROM "event_tickets"')) {
        return state.ticket ? [state.ticket] : [];
      }
      return [];
    },
  };
  const service = new EventTicketsService(
    prisma as unknown as PrismaService,
    {} as StripePaymentApi,
    config({ TICKET_QR_SECRET: options?.secret === undefined ? SECRET : options.secret ?? undefined }),
    { recover: async () => undefined } as TicketRefundService,
  );
  return { service, state };
}

function paidTicket(overrides: Partial<ScanTicket> = {}): ScanTicket {
  return {
    id: 'ticket-1',
    status: 'paid',
    checked_in_at: null,
    user_id: userId,
    username: 'lea',
    first_name: 'Léa',
    last_name: 'Martin',
    start_date: new Date('2026-12-11T16:00:00.000Z'),
    end_date: new Date('2026-12-11T20:00:00.000Z'),
    amount_cents: 1500,
    currency: 'EUR',
    ...overrides,
  };
}

function tokenFor(ticketId = 'ticket-1', exp = Math.floor(Date.now() / 1000) + 3600, forEvent = eventId) {
  return signTicketQr({ ticket_id: ticketId, event_id: forEvent, exp }, SECRET);
}

describe('jeton QR', () => {
  it('expire à la fin de l’événement, ou au début si elle manque', () => {
    const start = new Date('2026-12-11T16:00:00.000Z');
    const end = new Date('2026-12-11T20:00:00.000Z');
    expect(ticketQrExpiresAt(start, end)).toEqual(end);
    expect(qrExpirySeconds(start, null)).toBe(Math.floor(start.getTime() / 1000));
  });

  it('refuse une signature modifiée et un jeton expiré', () => {
    const token = tokenFor();
    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    expect(readTicketQr(tampered, SECRET, new Date()).ok).toBe(false);
    expect(readTicketQr(token, 'autre-secret', new Date()).ok).toBe(false);
    const expired = tokenFor('ticket-1', Math.floor(Date.now() / 1000) - 5);
    expect(readTicketQr(expired, SECRET, new Date())).toEqual({ ok: false, reason: 'expired' });
    expect(readTicketQr(token, SECRET, new Date()).ok).toBe(true);
  });
});

describe('contrôle d’un billet', () => {
  it('ajoute qr_token seulement quand le billet est payé', async () => {
    const { service } = harness();
    const paid = await service.getMine(eventId, userId);
    expect(paid.status).toBe('paid');
    if (!('qr_token' in paid)) {
      throw new Error('qr_token attendu');
    }
    expect(paid.qr_token).toEqual(expect.any(String));
    const read = readTicketQr(paid.qr_token, SECRET, new Date('2026-12-11T18:00:00.000Z'));
    expect(read.ok && read.payload).toMatchObject({
      ticket_id: 'ticket-1',
      event_id: eventId,
      exp: Math.floor(new Date('2026-12-11T20:00:00.000Z').getTime() / 1000),
    });

    const pending = harness({ ticket: paidTicket({ status: 'pending' }), secret: null });
    await expect(pending.service.getMine(eventId, userId)).resolves.toEqual({
      ticket_id: 'ticket-1',
      status: 'pending',
      amount_cents: 1500,
      currency: 'EUR',
      event: { image_url: null, video_url: null },
    });
  });

  it('répond 503 si le secret manque au moment de signer un billet payé', async () => {
    const { service } = harness({ secret: null });
    await expect(service.getMine(eventId, userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.checkIn(eventId, creatorId, 'token')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('enregistre le premier scan et confirme le second sans erreur', async () => {
    const { service, state } = harness();
    const first = await service.checkIn(eventId, creatorId, tokenFor());
    const second = await service.checkIn(eventId, creatorId, tokenFor());
    expect(first).toEqual({
      status: 'checked_in',
      ticket_id: 'ticket-1',
      participant: { id: userId, name: 'Léa Martin' },
      checked_in_at: new Date('2026-12-11T18:00:00.000Z'),
    });
    expect(second.status).toBe('already_checked_in');
    expect(second.checked_in_at).toEqual(first.checked_in_at);
    expect(state.updates).toBe(1);
  });

  it('refuse un non-créateur, un jeton invalide, un billet inconnu, ou un billet non payé', async () => {
    const { service } = harness();
    await expect(service.checkIn(eventId, userId, tokenFor())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.checkIn(eventId, creatorId, 'pas-un-jeton')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.checkIn(eventId, creatorId, tokenFor('ticket-1', Math.floor(Date.now() / 1000) - 5)))
      .rejects.toMatchObject({ response: { message: 'Jeton QR expiré' } });
    await expect(service.checkIn(eventId, creatorId, tokenFor('ticket-1', Math.floor(Date.now() / 1000) + 60, 'autre-event')))
      .rejects.toMatchObject({ response: { message: 'Jeton QR invalide' } });

    const missing = harness({ ticket: null });
    await expect(missing.service.checkIn(eventId, creatorId, tokenFor())).rejects.toBeInstanceOf(NotFoundException);

    const pending = harness({ ticket: paidTicket({ status: 'pending' }) });
    await expect(pending.service.checkIn(eventId, creatorId, tokenFor())).rejects.toBeInstanceOf(ConflictException);
    await expect(pending.service.checkIn(eventId, creatorId, tokenFor())).rejects.toMatchObject({
      response: { code: 'ticket_not_paid' },
    });

    const refunded = harness({ ticket: paidTicket({ status: 'refunded' }) });
    await expect(refunded.service.checkIn(eventId, creatorId, tokenFor())).rejects.toMatchObject({
      response: { code: 'ticket_refunded' },
    });
  });
});
