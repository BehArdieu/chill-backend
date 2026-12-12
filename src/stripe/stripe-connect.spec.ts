import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import Stripe from 'stripe';
import { PrismaService } from '../common/prisma/prisma.service';
import { StripeConnectApi } from './stripe-connect.api';
import {
  stripeNotConfigured,
  stripeOnboardingRequired,
  STRIPE_ONBOARDING_REQUIRED,
} from './stripe-connect.errors';
import {
  connectAppUrl,
  connectReturnUrls,
  ConnectSnapshot,
  platformCollectsLosses,
  snapshotFromStripeAccount,
  toConnectStatus,
} from './stripe-connect';
import { StripeConnectService } from './stripe-connect.service';

function config(values: Record<string, string | undefined>) {
  return { get: (key: string) => values[key] } as ConfigService;
}

describe('contrat Connect', () => {
  it('ne garde que les drapeaux, pas les pièces ni l’IBAN', () => {
    const snapshot = snapshotFromStripeAccount({
      id: 'acct_123',
      charges_enabled: true,
      payouts_enabled: false,
      details_submitted: true,
      external_accounts: { data: [{ last4: '4242' }] },
    } as { id: string; charges_enabled: boolean; payouts_enabled: boolean; details_submitted: boolean });

    expect(snapshot).toEqual({
      stripe_account_id: 'acct_123',
      charges_enabled: true,
      payouts_enabled: false,
      details_submitted: true,
    });
    expect(Object.keys(snapshot).sort()).toEqual([
      'charges_enabled',
      'details_submitted',
      'payouts_enabled',
      'stripe_account_id',
    ]);
  });

  it('repère un compte dont la plateforme assume les pertes', () => {
    expect(platformCollectsLosses({ controller: { losses: { payments: 'application' } } })).toBe(true);
    expect(platformCollectsLosses({ controller: { losses: { payments: 'stripe' } } })).toBe(false);
    expect(platformCollectsLosses({})).toBe(false);
  });

  it('décrit un créateur sans compte', () => {
    expect(toConnectStatus(null)).toEqual({
      has_account: false,
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: false,
    });
  });

  it('construit les URL HTTPS depuis PUBLIC_API_URL, ou les URL explicites', () => {
    expect(connectReturnUrls({ PUBLIC_API_URL: 'https://api.chill.app/' })).toEqual({
      returnUrl: 'https://api.chill.app/stripe/connect/return',
      refreshUrl: 'https://api.chill.app/stripe/connect/refresh',
    });
    expect(connectReturnUrls({
      PUBLIC_API_URL: 'https://api.chill.app',
      STRIPE_CONNECT_RETURN_URL: 'https://app.chill.app/stripe/return',
      STRIPE_CONNECT_REFRESH_URL: 'https://app.chill.app/stripe/refresh',
    })).toEqual({
      returnUrl: 'https://app.chill.app/stripe/return',
      refreshUrl: 'https://app.chill.app/stripe/refresh',
    });
    expect(connectReturnUrls({ STRIPE_CONNECT_RETURN_URL: 'https://app.chill.app/return' })).toBeNull();
    expect(connectReturnUrls({})).toBeNull();
  });

  it('redirige vers le schéma d’appli', () => {
    expect(connectAppUrl(undefined, 'return')).toBe('chill://stripe-connect/return');
    expect(connectAppUrl('chill://paiements/', 'refresh')).toBe('chill://paiements/refresh');
  });

  it('pose le code stripe_onboarding_required', () => {
    expect(stripeOnboardingRequired().getResponse()).toEqual({
      success: false,
      code: STRIPE_ONBOARDING_REQUIRED,
      message: 'Termine la vérification Stripe avant de publier un événement payant.',
    });
    expect(stripeNotConfigured().getResponse()).toEqual({
      success: false,
      message: 'Stripe non configuré',
    });
  });
});

describe('onboarding Connect', () => {
  const userId = '6b0d0b1a-1c2d-4e3f-8a9b-0c1d2e3f4a5b';

  function harness(options?: {
    configured?: boolean;
    env?: Record<string, string | undefined>;
    retrieveError?: unknown;
    platformCollectsLosses?: boolean;
  }) {
    const rows = new Map<string, ConnectSnapshot & { user_id: string }>();
    const calls = { create: 0, retrieve: 0, link: 0 };
    let linkInput: { accountId: string; returnUrl: string; refreshUrl: string } | null = null;
    const stripe = {
      isConfigured: () => options?.configured !== false,
      createExpressAccount: async () => {
        calls.create += 1;
        return {
          stripe_account_id: 'acct_new',
          charges_enabled: false,
          payouts_enabled: false,
          details_submitted: false,
        };
      },
      retrieveAccount: async (accountId: string) => {
        const viewed = await stripe.describeAccount(accountId);
        return viewed.snapshot;
      },
      describeAccount: async (accountId: string) => {
        calls.retrieve += 1;
        if (options?.retrieveError) {
          throw options.retrieveError;
        }
        return {
          snapshot: {
            stripe_account_id: accountId,
            charges_enabled: true,
            payouts_enabled: true,
            details_submitted: true,
          },
          platformCollectsLosses: options?.platformCollectsLosses === true,
        };
      },
      createOnboardingLink: async (input: { accountId: string; returnUrl: string; refreshUrl: string }) => {
        calls.link += 1;
        linkInput = input;
        return 'https://connect.stripe.com/setup/s/test';
      },
    };
    const prisma = {
      stripeConnectAccount: {
        findUnique: async ({ where }: { where: { user_id: string } }) => rows.get(where.user_id) ?? null,
        create: async ({ data }: { data: ConnectSnapshot & { user_id: string } }) => {
          const row = { ...data };
          rows.set(data.user_id, row);
          return row;
        },
        update: async ({ where, data }: { where: { user_id: string }; data: ConnectSnapshot }) => {
          const row = { ...rows.get(where.user_id)!, ...data };
          rows.set(where.user_id, row);
          return row;
        },
      },
      user: {
        findUnique: async () => ({ email: 'lea@chill.app' }),
      },
    };
    const service = new StripeConnectService(
      prisma as unknown as PrismaService,
      stripe as unknown as StripeConnectApi,
      config({ PUBLIC_API_URL: 'https://api.chill.app', ...options?.env }),
    );
    return { service, rows, calls, getLinkInput: () => linkInput };
  }

  it('lit l’état en base sans appeler Stripe', async () => {
    const { service, calls } = harness();
    await expect(service.status(userId)).resolves.toEqual({
      has_account: false,
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: false,
    });
    expect(calls.create).toBe(0);
    expect(calls.retrieve).toBe(0);
  });

  it('relit le compte chez Stripe et enregistre les drapeaux', async () => {
    const { service, rows, calls } = harness();
    rows.set(userId, {
      user_id: userId,
      stripe_account_id: 'acct_old',
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: false,
    });

    await expect(service.status(userId)).resolves.toEqual({
      has_account: true,
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    });
    expect(calls.retrieve).toBe(1);
    expect(rows.get(userId)).toEqual({
      user_id: userId,
      stripe_account_id: 'acct_old',
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    });
    await expect(service.chargesEnabled(userId)).resolves.toBe(true);
  });

  it('renvoie les drapeaux en base si Stripe échoue', async () => {
    const { service, rows, calls } = harness({ retrieveError: new Error('stripe down') });
    rows.set(userId, {
      user_id: userId,
      stripe_account_id: 'acct_old',
      charges_enabled: false,
      payouts_enabled: true,
      details_submitted: true,
    });

    await expect(service.status(userId)).resolves.toEqual({
      has_account: true,
      charges_enabled: false,
      payouts_enabled: true,
      details_submitted: true,
    });
    expect(calls.retrieve).toBe(1);
    expect(rows.get(userId)?.charges_enabled).toBe(false);
  });

  it('répond 503 sans créer de compte si la clé manque', async () => {
    const { service, calls } = harness({ configured: false });
    await expect(service.onboardingLink(userId)).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.onboardingLink(userId)).rejects.toMatchObject({
      response: { message: 'Stripe non configuré' },
    });
    expect(calls.create).toBe(0);
  });

  it('répond 503 si aucune URL de retour n’est configurable', async () => {
    const { service, calls } = harness({ env: { PUBLIC_API_URL: '  ' } });
    await expect(service.onboardingLink(userId)).rejects.toMatchObject({
      response: { message: 'URL de retour Stripe non configurée' },
    });
    expect(calls.create).toBe(0);
  });

  it('crée un compte Express puis réutilise la ligne et rafraîchit les drapeaux', async () => {
    const { service, calls, rows, getLinkInput } = harness();

    await expect(service.onboardingLink(userId)).resolves.toEqual({
      url: 'https://connect.stripe.com/setup/s/test',
    });
    expect(calls.create).toBe(1);
    expect(getLinkInput()).toEqual({
      accountId: 'acct_new',
      returnUrl: 'https://api.chill.app/stripe/connect/return',
      refreshUrl: 'https://api.chill.app/stripe/connect/refresh',
    });

    await service.onboardingLink(userId);
    expect(calls.create).toBe(1);
    expect(calls.retrieve).toBe(1);
    expect(calls.link).toBe(2);
    expect(rows.get(userId)?.charges_enabled).toBe(true);

    await expect(service.status(userId)).resolves.toEqual({
      has_account: true,
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    });
    await expect(service.chargesEnabled(userId)).resolves.toBe(true);
  });

  it('remplace un compte déjà stocké dont la plateforme assume les pertes', async () => {
    const { service, rows, calls, getLinkInput } = harness({ platformCollectsLosses: true });
    rows.set(userId, {
      user_id: userId,
      stripe_account_id: 'acct_old',
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: true,
    });

    await expect(service.onboardingLink(userId)).resolves.toEqual({
      url: 'https://connect.stripe.com/setup/s/test',
    });
    expect(calls.create).toBe(1);
    expect(calls.retrieve).toBe(1);
    expect(rows.get(userId)?.stripe_account_id).toBe('acct_new');
    expect(getLinkInput()).toEqual({
      accountId: 'acct_new',
      returnUrl: 'https://api.chill.app/stripe/connect/return',
      refreshUrl: 'https://api.chill.app/stripe/connect/refresh',
    });
  });
});

describe('client Stripe', () => {
  class ProbeApi extends StripeConnectApi {
    builds = 0;

    protected createClient(): Stripe {
      this.builds += 1;
      return {
        accounts: {
          create: async () => ({
            id: 'acct_probe',
            charges_enabled: false,
            payouts_enabled: false,
            details_submitted: false,
          }),
        },
      } as unknown as Stripe;
    }
  }

  it('ne construit pas le SDK au démarrage, et refuse l’appel sans clé', async () => {
    const api = new ProbeApi(config({ STRIPE_SECRET_KEY: '   ' }));
    expect(api.isConfigured()).toBe(false);
    expect(api.builds).toBe(0);
    await expect(api.createExpressAccount({ userId: 'user', email: null })).rejects.toMatchObject({
      response: { message: 'Stripe non configuré' },
    });
    expect(api.builds).toBe(0);
  });

  it('refuse une clé publique sans appeler Stripe', async () => {
    const api = new ProbeApi(config({ STRIPE_SECRET_KEY: 'pk_test_unit' }));
    await expect(api.createExpressAccount({ userId: 'user', email: null })).rejects.toMatchObject({
      response: {
        success: false,
        code: 'stripe_invalid_key',
        message: 'Une clé publique Stripe (pk_…) a été utilisée à la place de la clé secrète.',
      },
    });
    expect(api.builds).toBe(0);
  });

  it('demande à Stripe d’assumer les pertes, sans type express', async () => {
    let params: Record<string, unknown> | undefined;
    class CaptureApi extends StripeConnectApi {
      protected createClient(): Stripe {
        return {
          accounts: {
            create: async (input: Record<string, unknown>) => {
              params = input;
              return {
                id: 'acct_probe',
                charges_enabled: false,
                payouts_enabled: false,
                details_submitted: false,
              };
            },
          },
        } as unknown as Stripe;
      }
    }
    const api = new CaptureApi(config({ STRIPE_SECRET_KEY: 'sk_test_unit' }));
    await api.createExpressAccount({ userId: 'user-1', email: 'lea@chill.app' });
    expect(params).toEqual({
      country: 'FR',
      email: 'lea@chill.app',
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      controller: {
        stripe_dashboard: { type: 'express' },
        fees: { payer: 'application' },
        losses: { payments: 'stripe' },
        requirement_collection: 'stripe',
      },
      metadata: { chill_user_id: 'user-1' },
    });
    expect(params).not.toHaveProperty('type');
  });

  it('construit le SDK seulement au premier appel', async () => {
    const api = new ProbeApi(config({ STRIPE_SECRET_KEY: 'sk_test_unit' }));
    expect(api.builds).toBe(0);
    await expect(api.createExpressAccount({ userId: 'user', email: null })).resolves.toEqual({
      stripe_account_id: 'acct_probe',
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: false,
    });
    expect(api.builds).toBe(1);
  });
});
