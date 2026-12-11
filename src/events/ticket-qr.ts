import { createHmac, timingSafeEqual } from 'crypto';
import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';

export type TicketQrPayload = {
  ticket_id: string;
  event_id: string;
  exp: number;
};

export type TicketQrResult =
  | { ok: true; payload: TicketQrPayload }
  | { ok: false; reason: 'invalid' | 'expired' };

export function ticketQrExpiresAt(start: Date, end: Date | null): Date {
  return end ?? start;
}

export function signTicketQr(payload: TicketQrPayload, secret: string): string {
  const body = Buffer.from(JSON.stringify({
    ticket_id: payload.ticket_id,
    event_id: payload.event_id,
    exp: payload.exp,
  })).toString('base64url');
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function readTicketQr(token: string, secret: string, now: Date): TicketQrResult {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: 'invalid' };
  }
  const [body, signature] = parts;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return { ok: false, reason: 'invalid' };
  }

  let parsed: Partial<TicketQrPayload>;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<TicketQrPayload>;
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (!parsed
    || typeof parsed.ticket_id !== 'string'
    || !parsed.ticket_id
    || typeof parsed.event_id !== 'string'
    || !parsed.event_id
    || typeof parsed.exp !== 'number'
    || !Number.isFinite(parsed.exp)) {
    return { ok: false, reason: 'invalid' };
  }
  if (parsed.exp * 1000 <= now.getTime()) {
    return { ok: false, reason: 'expired' };
  }
  return {
    ok: true,
    payload: {
      ticket_id: parsed.ticket_id,
      event_id: parsed.event_id,
      exp: parsed.exp,
    },
  };
}

export function qrExpirySeconds(start: Date, end: Date | null): number {
  return Math.floor(ticketQrExpiresAt(start, end).getTime() / 1000);
}

export function qrNotConfigured(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    success: false,
    message: 'Jeton QR non configuré',
  });
}

export function qrInvalid(): BadRequestException {
  return new BadRequestException({
    success: false,
    message: 'Jeton QR invalide',
  });
}

export function qrExpired(): BadRequestException {
  return new BadRequestException({
    success: false,
    message: 'Jeton QR expiré',
  });
}

export function checkInForbidden(): ForbiddenException {
  return new ForbiddenException('Seul le créateur peut contrôler les billets.');
}

export function ticketNotPaid(): ConflictException {
  return new ConflictException({
    success: false,
    code: 'ticket_not_paid',
    message: 'Ce billet n’est pas payé.',
  });
}
