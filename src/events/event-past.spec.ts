import { ConflictException } from '@nestjs/common';
import { EVENT_ALREADY_STARTED, eventAlreadyStarted, isEventStarted } from './event-past';

describe('événement déjà commencé', () => {
  const now = new Date('2026-12-29T12:00:00.000Z');

  it('refuse dès que start_date est strictement passée', () => {
    expect(isEventStarted(new Date('2026-12-29T11:59:59.999Z'), now)).toBe(true);
    expect(isEventStarted('2026-12-28T18:00:00.000Z', now)).toBe(true);
  });

  it('laisse passer un événement qui commence maintenant ou plus tard', () => {
    expect(isEventStarted(now, now)).toBe(false);
    expect(isEventStarted(new Date('2026-12-29T12:00:00.001Z'), now)).toBe(false);
    expect(isEventStarted('2026-12-30T18:00:00.000Z', now)).toBe(false);
  });

  it('répond 409 avec un message clair', () => {
    const error = eventAlreadyStarted();
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getStatus()).toBe(409);
    expect(error.message).toBe(EVENT_ALREADY_STARTED);
  });
});
