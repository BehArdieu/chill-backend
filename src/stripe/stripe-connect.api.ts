import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe = require('stripe');
import { rejectPublishableSecret, stripeNotConfigured, stripeUnavailable } from './stripe-connect.errors';
import { ConnectSnapshot, platformCollectsLosses, snapshotFromStripeAccount } from './stripe-connect';

export type ConnectAccountView = {
  snapshot: ConnectSnapshot;
  platformCollectsLosses: boolean;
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
      const account = await this.sdk().accounts.create({
        country: 'FR',
        email: input.email ?? undefined,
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
        metadata: { chill_user_id: input.userId },
      });
      return snapshotFromStripeAccount(account);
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
      const account = await this.sdk().accounts.retrieve(accountId);
      return {
        snapshot: snapshotFromStripeAccount(account),
        platformCollectsLosses: platformCollectsLosses(account),
      };
    } catch (error) {
      throw stripeUnavailable(error, 'retrieveAccount');
    }
  }

  async createOnboardingLink(input: {
    accountId: string;
    returnUrl: string;
    refreshUrl: string;
  }): Promise<string> {
    try {
      const link = await this.sdk().accountLinks.create({
        account: input.accountId,
        type: 'account_onboarding',
        return_url: input.returnUrl,
        refresh_url: input.refreshUrl,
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
