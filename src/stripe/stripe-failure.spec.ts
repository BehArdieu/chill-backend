import { ServiceUnavailableException } from '@nestjs/common';
import { stripeNotConfigured, stripeUnavailable } from './stripe-connect.errors';
import { classifyStripeFailure } from './stripe-failure';

const LEAKED_KEY = 'sk_test_supersecretvalue';

describe('échec d’un appel Stripe', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('signale une clé invalide sans recopier la clé', () => {
    const logs: string[] = [];
    jest.spyOn(console, 'error').mockImplementation((line?: unknown) => {
      logs.push(String(line));
    });
    const error = stripeUnavailable({
      type: 'StripeAuthenticationError',
      rawType: 'authentication_error',
      message: `Invalid API Key provided: ${LEAKED_KEY}`,
    });

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toEqual({
      success: false,
      code: 'stripe_invalid_key',
      message: 'La clé secrète Stripe est invalide.',
    });
    expect(logs.join('\n')).toContain('StripeAuthenticationError/authentication_error');
    expect(logs.join('\n')).not.toContain(LEAKED_KEY);
  });

  it('reconnaît une clé publique renvoyée par Stripe', () => {
    expect(classifyStripeFailure({
      type: 'StripeInvalidRequestError',
      rawType: 'invalid_request_error',
      message: 'This API call cannot be made with a publishable API key. Please use a secret API key.',
    })).toMatchObject({
      code: 'stripe_invalid_key',
      message: 'Une clé publique Stripe (pk_…) a été utilisée à la place de la clé secrète.',
    });
  });

  it('reconnaît un compte plateforme sans Connect', () => {
    const failure = classifyStripeFailure({
      type: 'StripeInvalidRequestError',
      rawType: 'invalid_request_error',
      message: "You can only create new accounts if you've signed up for Connect, which you can do at https://dashboard.stripe.com/account/applications/settings.",
    });
    expect(failure).toMatchObject({
      code: 'stripe_connect_not_enabled',
      message: 'Active Stripe Connect dans le tableau de bord Stripe.',
    });
    expect(failure.logType).toBe('StripeInvalidRequestError/invalid_request_error');
  });

  it('laisse les autres échecs dans stripe_api_error', () => {
    const logs: string[] = [];
    jest.spyOn(console, 'error').mockImplementation((line?: unknown) => {
      logs.push(String(line));
    });
    const error = stripeUnavailable({
      type: 'StripeAPIError',
      rawType: 'api_error',
      code: 'api_error',
      message: `échec interne ${LEAKED_KEY}`,
    });
    expect(error.getResponse()).toEqual({
      success: false,
      code: 'stripe_api_error',
      message: 'Stripe n’a pas pu traiter l’appel.',
    });
    expect(logs.join('\n')).toContain('code=api_error');
    expect(logs.join('\n')).not.toContain(LEAKED_KEY);
  });

  it('relance une erreur HTTP déjà classée', () => {
    const missing = stripeNotConfigured();
    expect(() => stripeUnavailable(missing)).toThrow(missing);
  });
});
