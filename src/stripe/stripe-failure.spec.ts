import { ServiceUnavailableException } from '@nestjs/common';
import { stripeNotConfigured, stripeUnavailable } from './stripe-connect.errors';
import { classifyStripeFailure, formatStripeFailureLog } from './stripe-failure';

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
      param: 'api_key',
      requestId: 'req_authunit',
    }, 'retrieveAccount');

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toEqual({
      success: false,
      code: 'stripe_invalid_key',
      message: 'La clé secrète Stripe est invalide.',
    });
    expect(logs.join('\n')).toContain('retrieveAccount, StripeAuthenticationError/authentication_error');
    expect(logs.join('\n')).toContain('param=api_key, request=req_authunit');
    expect(logs.join('\n')).toContain('Invalid API Key provided: [secret]');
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
    expect(logs.join('\n')).toContain('[secret]');
    expect(logs.join('\n')).not.toContain(LEAKED_KEY);
  });

  it('journalise le message, le paramètre et la requête sans secret', () => {
    const line = formatStripeFailureLog('retrieveAccount', {
      type: 'StripeInvalidRequestError',
      rawType: 'invalid_request_error',
      message: `Compte refusé\nclé ${LEAKED_KEY} et whsec_webhooksecret`,
      param: 'transfer_data[destination]',
      requestId: 'req_unitrequest',
    });
    expect(line).toBe(
      'Appel Stripe échoué (retrieveAccount, StripeInvalidRequestError/invalid_request_error, code=none, param=transfer_data[destination], request=req_unitrequest): Compte refusé clé [secret] et [secret]',
    );
    expect(line).not.toContain(LEAKED_KEY);
    expect(line).not.toContain('whsec_webhooksecret');
  });

  it('masque un paramètre ou une requête illisibles', () => {
    const line = formatStripeFailureLog('createOnboardingLink', {
      type: 'StripeInvalidRequestError',
      rawType: 'invalid_request_error',
      message: '',
      param: 'controller secret sk_live_abc',
      requestId: 'not-a-request',
    });
    expect(line).toContain('createOnboardingLink');
    expect(line).toContain('param=unsafe, request=unsafe');
    expect(line).toContain('(sans message)');
    expect(line).not.toContain('sk_live_abc');
  });

  it('garde le message Stripe au-delà de 300 caractères', () => {
    const guidance = `Stripe no longer recommends Accounts v1. ${'Use POST /v2/core/accounts. '.repeat(40)}`;
    const line = formatStripeFailureLog('createExpressAccount', {
      type: 'StripeInvalidRequestError',
      rawType: 'invalid_request_error',
      message: guidance,
      requestId: 'req_long',
    });
    expect(line.length).toBeGreaterThan(300);
    expect(line).toContain('POST /v2/core/accounts');
    expect(line.endsWith('…')).toBe(false);
  });

  it('relance une erreur HTTP déjà classée', () => {
    const missing = stripeNotConfigured();
    expect(() => stripeUnavailable(missing)).toThrow(missing);
  });
});
