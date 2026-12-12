import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe = require('stripe');
import { rejectPublishableSecret, stripeNotConfigured, stripeUnavailable } from './stripe-connect.errors';
import {
  accountMustBeReplaced,
  ConnectSnapshot,
  snapshotFromV2Account,
  V2ConnectAccount,
  v2AccountIncompatible,
} from './stripe-connect';

export type ConnectAccountView = {
  snapshot: ConnectSnapshot;
  replace: boolean;
};

export type StripeConnectClient = {
  isConfigured(): boolean;
  createExpressAccount(input: { userId: string; email: string | null }): Promise<ConnectSnapshot>;
  retrieveAccount(accountId: string): Promise<ConnectSnapshot>;
  describeAccount(accountId: string): Promise<ConnectAccountView>;
  createOnboardingLink(input: { accountId: string; returnUrl: string; refreshUrl: string }): Promise<string>;
};

@Injectable()
export class StripeConnectApi implements StripeConnectClient {
  private client: Stripe | null = null;

  constructor(private config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.secret());
  }

  async createExpressAccount(input: { userId: string; email: string | null }): Promise<ConnectSnapshot> {
    try {
      const account = await this.sdk().v2.core.accounts.create({
        contact_email: input.email ?? undefined,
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
        metadata: { chill_user_id: input.userId },
        include: ['configuration.recipient', 'configuration.merchant', 'defaults', 'requirements'],
      });
      return snapshotFromV2Account(account);
    } catch (error) {
      throw stripeUnavailable(error, 'createExpressAccount');
    }
  }

  async retrieveAccount(accountId: string): Promise<ConnectSnapshot> {
    const viewed = await this.describeAccount(accountId);
    return viewed.snapshot;
  }

  async describeAccount(accountId: string): Promise<ConnectAccountView> {
    try {
      const account = await this.sdk().v2.core.accounts.retrieve(accountId, {
        include: ['configuration.recipient', 'configuration.merchant', 'defaults', 'requirements'],
      });
      return this.viewOf(account);
    } catch (error) {
      if (v2AccountIncompatible(error)) {
        return {
          snapshot: {
            stripe_account_id: accountId,
            charges_enabled: false,
            payouts_enabled: false,
            details_submitted: false,
          },
          replace: true,
        };
      }
      throw stripeUnavailable(error, 'retrieveAccount');
    }
  }

  private viewOf(account: V2ConnectAccount): ConnectAccountView {
    return {
      snapshot: snapshotFromV2Account(account),
      replace: accountMustBeReplaced(account),
    };
  }

  async createOnboardingLink(input: {
    accountId: string;
    returnUrl: string;
    refreshUrl: string;
  }): Promise<string> {
    try {
      const link = await this.sdk().v2.core.accountLinks.create({
        account: input.accountId,
        use_case: {
          type: 'account_onboarding',
          account_onboarding: {
            return_url: input.returnUrl,
            refresh_url: input.refreshUrl,
          },
        },
      });
      return link.url;
    } catch (error) {
      throw stripeUnavailable(error, 'createOnboardingLink');
    }
  }

  private secret(): string | undefined {
    const value = this.config.get<string>('STRIPE_SECRET_KEY');
    const trimmed = value?.trim();
    return trimmed || undefined;
  }

  private sdk(): Stripe {
    const key = this.secret();
    if (!key) {
      throw stripeNotConfigured();
    }
    rejectPublishableSecret(key);
    if (!this.client) {
      this.client = this.createClient(key);
    }
    return this.client;
  }

  protected createClient(secretKey: string): Stripe {
    return new Stripe(secretKey);
  }
}
