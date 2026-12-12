import { BadRequestException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import {
  STRIPE_INVALID_KEY,
  classifyStripeFailure,
  formatStripeFailureLog,
  isPublishableStripeKey,
} from './stripe-failure';

export const STRIPE_ONBOARDING_REQUIRED = 'stripe_onboarding_required';

export function stripeOnboardingRequired(): BadRequestException {
  return new BadRequestException({
    success: false,
    code: STRIPE_ONBOARDING_REQUIRED,
    message: 'Termine la vérification Stripe avant de publier un événement payant.',
  });
}

export function stripeNotConfigured(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    success: false,
    message: 'Stripe non configuré',
  });
}

export function stripeContactEmailMissing(): BadRequestException {
  return new BadRequestException({
    success: false,
    message: 'Un e-mail est requis pour ouvrir le compte Stripe.',
  });
}

export function stripeReturnUrlMissing(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    success: false,
    message: 'URL de retour Stripe non configurée',
  });
}

export function rejectPublishableSecret(key: string): void {
  if (!isPublishableStripeKey(key)) {
    return;
  }
  console.error('Appel Stripe échoué (local/publishable_key, code=publishable_key)');
  throw new ServiceUnavailableException({
    success: false,
    code: STRIPE_INVALID_KEY,
    message: 'Une clé publique Stripe (pk_…) a été utilisée à la place de la clé secrète.',
  });
}

export function stripeUnavailable(error: unknown, operation = 'stripe'): ServiceUnavailableException {
  if (error instanceof HttpException) {
    throw error;
  }
  console.error(formatStripeFailureLog(operation, error));
  const failure = classifyStripeFailure(error);
  return new ServiceUnavailableException({
    success: false,
    code: failure.code,
    message: failure.message,
  });
}
