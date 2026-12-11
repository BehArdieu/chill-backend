import { BadRequestException, HttpException, ServiceUnavailableException } from '@nestjs/common';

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

export function stripeReturnUrlMissing(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    success: false,
    message: 'URL de retour Stripe non configurée',
  });
}

export function stripeUnavailable(error: unknown): ServiceUnavailableException {
  if (error instanceof HttpException) {
    throw error;
  }
  const code = error && typeof error === 'object' && 'code' in error
    ? String((error as { code?: unknown }).code)
    : 'unknown';
  console.error(`Appel Stripe Connect échoué (${code})`);
  return new ServiceUnavailableException({
    success: false,
    message: 'Stripe indisponible',
  });
}
