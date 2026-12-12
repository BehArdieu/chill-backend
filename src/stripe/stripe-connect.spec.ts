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
  accountMustBeReplaced,
  connectAppUrl,
  connectReturnUrls,
  ConnectSnapshot,
  platformCollectsLosses,
  snapshotFromV2Account,
  toConnectStatus,
  v2AccountIncompatible,
  snapshotFromStripeAccount,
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

  it('mappe un compte v2 vers les drapeaux en base', () => {
    const ready = snapshotFromV2Account({
      id: 'acct_v2',
      configuration: {
        recipient: {
          capabilities: {
            stripe_balance: {
              stripe_transfers: { status: 'active' },
              payouts: { status: 'active' },
            },
          },
        },
      },
      requirements: { entries: [] },
    });
    expect(ready).toEqual({
      stripe_account_id: 'acct_v2',
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    });

    const waiting = snapshotFromV2Account({
      id: 'acct_v2',
      configuration: {
        recipient: {
          capabilities: {
            stripe_balance: {
              stripe_transfers: { status: 'pending' },
              payouts: { status: 'pending' },
            },
          },
        },
      },
      requirements: {
        entries: [{
          awaiting_action_from: 'user',
          minimum_deadline: { status: 'currently_due' },
        }],
      },
    });
    expect(waiting.charges_enabled).toBe(false);
    expect(waiting.details_submitted).toBe(false);

    const stripeReview = snapshotFromV2Account({
      id: 'acct_v2',
      requirements: {
        entries: [{
          awaiting_action_from: 'stripe',
          minimum_deadline: { status: 'currently_due' },
        }],
      },
    });
    expect(stripeReview.details_submitted).toBe(true);
  });

  it('remplace un compte v1 ou sans transferts, et garde un compte v2 en cours', () => {
    expect(accountMustBeReplaced({ id: 'acct_old' })).toBe(true);
    expect(accountMustBeReplaced({
      id: 'acct_losses',
      defaults: { responsibilities: { losses_collector: 'application' } },
      configuration: {
        recipient: {
          capabilities: { stripe_balance: { stripe_transfers: { status: 'active' } } },
        },
      },
    })).toBe(true);
    expect(accountMustBeReplaced({
      id: 'acct_ok',
      defaults: { responsibilities: { losses_collector: 'stripe' } },
      configuration: {
        recipient: {
          capabilities: { stripe_balance: { stripe_transfers: { status: 'pending' } } },
        },
      },
    })).toBe(false);
    expect(v2AccountIncompatible({ code: 'v1_account_instead_of_v2_account' })).toBe(true);
    expect(v2AccountIncompatible({
      message: 'Create connected accounts with POST /v2/core/accounts instead of Accounts v1',
    })).toBe(true);
    expect(v2AccountIncompatible({ code: 'account_invalid' })).toBe(false);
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
    replaceAccount?: boolean;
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
          replace: options?.replaceAccount === true,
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

  it('remplace un compte déjà stocké, v1 ou mal configuré', async () => {
    const { service, rows, calls, getLinkInput } = harness({ replaceAccount: true });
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
        v2: {
          core: {
            accountTokens: {
              create: async () => ({ id: 'accttok_probe' }),
            },
            accounts: {
              create: async () => ({ id: 'acct_probe' }),
            },
          },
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

  it('crée le token avec la clé publique, puis le compte sans contact_email', async () => {
    let tokenParams: Record<string, unknown> | undefined;
    let tokenOptions: { apiKey?: string } | undefined;
    let params: Record<string, unknown> | undefined;
    let linkParams: Record<string, unknown> | undefined;
    class CaptureApi extends StripeConnectApi {
      protected createClient(): Stripe {
        return {
          v2: {
            core: {
              accountTokens: {
                create: async (input: Record<string, unknown>, options?: { apiKey?: string }) => {
                  tokenParams = input;
                  tokenOptions = options;
                  return { id: 'accttok_probe' };
                },
              },
              accounts: {
                create: async (input: Record<string, unknown>) => {
                  params = input;
                  return {
                    id: 'acct_probe',
                    configuration: {
                      recipient: {
                        capabilities: {
                          stripe_balance: {
                            stripe_transfers: { status: 'pending' },
                            payouts: { status: 'pending' },
                          },
                        },
                      },
                    },
                    requirements: { entries: [] },
                  };
                },
                retrieve: async () => {
                  const error = new Error('v1 account');
                  (error as { code?: string }).code = 'v1_account_instead_of_v2_account';
                  throw error;
                },
              },
              accountLinks: {
                create: async (input: Record<string, unknown>) => {
                  linkParams = input;
                  return { url: 'https://connect.stripe.com/setup/s/v2' };
                },
              },
            },
          },
        } as unknown as Stripe;
      }
    }
    const api = new CaptureApi(config({
      STRIPE_SECRET_KEY: 'sk_test_unit',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_unit',
    }));
    await expect(api.createExpressAccount({ userId: 'user-1', email: 'lea@chill.app' })).resolves.toEqual({
      stripe_account_id: 'acct_probe',
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: true,
    });
    expect(tokenParams).toEqual({ contact_email: 'lea@chill.app' });
    expect(tokenParams).not.toHaveProperty('identity');
    expect(tokenOptions?.apiKey).toBe('pk_test_unit');
    expect(params).toEqual({
      account_token: 'accttok_probe',
      dashboard: 'express',
      identity: { country: 'FR' },
      defaults: {
        responsibilities: {
          fees_collector: 'application',
          losses_collector: 'stripe',
        },
      },
      configuration: {
        recipient: {
          capabilities: {
            stripe_balance: {
              stripe_transfers: { requested: true },
            },
          },
        },
        merchant: {
          capabilities: {
            card_payments: { requested: true },
          },
        },
      },
      metadata: { chill_user_id: 'user-1' },
      include: ['configuration.recipient', 'configuration.merchant', 'defaults', 'requirements'],
    });
    expect(params).not.toHaveProperty('contact_email');
    expect(params).not.toHaveProperty('contact_phone');
    expect(params).not.toHaveProperty('display_name');
    expect(params).not.toHaveProperty('type');
    expect(params).not.toHaveProperty('controller');
    expect((params?.identity as { country?: string }).country).toBe('FR');

    await expect(api.describeAccount('acct_old')).resolves.toEqual({
      snapshot: {
        stripe_account_id: 'acct_old',
        charges_enabled: false,
        payouts_enabled: false,
        details_submitted: false,
      },
      replace: true,
    });
    await expect(api.createOnboardingLink({
      accountId: 'acct_probe',
      returnUrl: 'https://api.chill.app/stripe/connect/return',
      refreshUrl: 'https://api.chill.app/stripe/connect/refresh',
    })).resolves.toBe('https://connect.stripe.com/setup/s/v2');
    expect(linkParams).toEqual({
      account: 'acct_probe',
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          return_url: 'https://api.chill.app/stripe/connect/return',
          refresh_url: 'https://api.chill.app/stripe/connect/refresh',
        },
      },
    });
  });

  it('refuse sans e-mail et sans clé publique, avant le token', async () => {
    const api = new ProbeApi(config({
      STRIPE_SECRET_KEY: 'sk_test_unit',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_unit',
    }));
    await expect(api.createExpressAccount({ userId: 'user', email: '  ' })).rejects.toMatchObject({
      response: { message: 'Un e-mail est requis pour ouvrir le compte Stripe.' },
    });
    expect(api.builds).toBe(1);

    const missingKey = new ProbeApi(config({ STRIPE_SECRET_KEY: 'sk_test_unit' }));
    await expect(missingKey.createExpressAccount({ userId: 'user', email: 'lea@chill.app' })).rejects.toMatchObject({
      response: { message: 'Stripe non configuré' },
    });

    const secretAsPublishable = new ProbeApi(config({
      STRIPE_SECRET_KEY: 'sk_test_unit',
      STRIPE_PUBLISHABLE_KEY: 'sk_test_unit',
    }));
    await expect(secretAsPublishable.createExpressAccount({
      userId: 'user',
      email: 'lea@chill.app',
    })).rejects.toMatchObject({
      response: {
        code: 'stripe_invalid_key',
        message: 'La création du compte Stripe exige la clé publique (pk_…).',
      },
    });
  });

  it('construit le SDK seulement au premier appel', async () => {
    const api = new ProbeApi(config({
      STRIPE_SECRET_KEY: 'sk_test_unit',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_unit',
    }));
    expect(api.builds).toBe(0);
    await expect(api.createExpressAccount({ userId: 'user', email: 'lea@chill.app' })).resolves.toEqual({
      stripe_account_id: 'acct_probe',
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: false,
    });
    expect(api.builds).toBe(1);
  });
});
