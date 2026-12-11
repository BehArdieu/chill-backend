import { BadRequestException, ConflictException, HttpException, HttpStatus } from '@nestjs/common';
import { STRIPE_ONBOARDING_REQUIRED } from './stripe-connect.errors';

export function paymentRequired(): HttpException {
  return new HttpException(
    {
      success: false,
      code: 'payment_required',
      message: 'Cet événement est payant.',
    },
    HttpStatus.PAYMENT_REQUIRED,
  );
}

export function organizerChargesRequired(): BadRequestException {
  return new BadRequestException({
    success: false,
    code: STRIPE_ONBOARDING_REQUIRED,
    message: 'Le créateur n’a pas terminé la vérification Stripe.',
  });
}

export function amountBelowMinimumError(): BadRequestException {
  return new BadRequestException({
    success: false,
    code: 'amount_below_minimum',
    message: 'Le prix minimum d’un billet payant est 50 centimes.',
  });
}

export function eventIsFree(): BadRequestException {
  return new BadRequestException({
    success: false,
    code: 'event_is_free',
    message: 'Cet événement est gratuit.',
  });
}

export function alreadyPaid(): ConflictException {
  return new ConflictException({
    success: false,
    code: 'already_paid',
    message: 'Ce billet est déjà payé.',
  });
}

export function ticketRefunded(): ConflictException {
  return new ConflictException({
    success: false,
    code: 'ticket_refunded',
    message: 'Ce billet a été remboursé.',
  });
}
