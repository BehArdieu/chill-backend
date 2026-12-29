import { ConflictException } from '@nestjs/common';

export const EVENT_ALREADY_STARTED = 'Cet événement a déjà commencé';

export function eventStartDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/** Vrai dès que `start_date` est strictement avant maintenant. */
export function isEventStarted(startDate: Date | string, now: Date = new Date()): boolean {
  return eventStartDate(startDate).getTime() < now.getTime();
}

export function eventAlreadyStarted(): ConflictException {
  return new ConflictException(EVENT_ALREADY_STARTED);
}
