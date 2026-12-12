import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../common/prisma/prisma.service';
import { StripeConnectApi } from './stripe-connect.api';
import { stripeNotConfigured, stripeReturnUrlMissing } from './stripe-connect.errors';
import {
  connectReturnUrls,
  ConnectStatus,
  isUniqueViolation,
  toConnectStatus,
} from './stripe-connect';

@Injectable()
export class StripeConnectService {
  constructor(
    private prisma: PrismaService,
    private stripe: StripeConnectApi,
    private config: ConfigService,
  ) {}

  async status(userId: string): Promise<ConnectStatus> {
    const account = await this.prisma.stripeConnectAccount.findUnique({
      where: { user_id: userId },
      select: {
        stripe_account_id: true,
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
      },
    });
    if (!account) {
      return toConnectStatus(null);
    }

    try {
      const refreshed = await this.stripe.retrieveAccount(account.stripe_account_id);
      await this.prisma.stripeConnectAccount.update({
        where: { user_id: userId },
        data: {
          charges_enabled: refreshed.charges_enabled,
          payouts_enabled: refreshed.payouts_enabled,
          details_submitted: refreshed.details_submitted,
        },
      });
      return toConnectStatus(refreshed);
    } catch {
      console.error('Statut Connect non rafraîchi, réponse depuis la base');
      return toConnectStatus(account);
    }
  }

  async chargesEnabled(userId: string): Promise<boolean> {
    const account = await this.status(userId);
    return account.charges_enabled;
  }

  async onboardingLink(userId: string): Promise<{ url: string }> {
    if (!this.stripe.isConfigured()) {
      throw stripeNotConfigured();
    }
    const urls = connectReturnUrls({
      PUBLIC_API_URL: this.config.get<string>('PUBLIC_API_URL'),
      STRIPE_CONNECT_RETURN_URL: this.config.get<string>('STRIPE_CONNECT_RETURN_URL'),
      STRIPE_CONNECT_REFRESH_URL: this.config.get<string>('STRIPE_CONNECT_REFRESH_URL'),
    });
    if (!urls) {
      throw stripeReturnUrlMissing();
    }

    let account = await this.prisma.stripeConnectAccount.findUnique({
      where: { user_id: userId },
    });

    if (!account) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });
      const created = await this.stripe.createExpressAccount({
        userId,
        email: user?.email ?? null,
      });
      try {
        account = await this.prisma.stripeConnectAccount.create({
          data: { user_id: userId, ...created },
        });
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error;
        }
        account = await this.prisma.stripeConnectAccount.findUnique({
          where: { user_id: userId },
        });
      }
    } else {
      const viewed = await this.stripe.describeAccount(account.stripe_account_id);
      if (viewed.platformCollectsLosses) {
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          select: { email: true },
        });
        const created = await this.stripe.createExpressAccount({
          userId,
          email: user?.email ?? null,
        });
        console.error(`Compte Connect ${account.stripe_account_id} remplacé : la plateforme en assumait les pertes`);
        account = await this.prisma.stripeConnectAccount.update({
          where: { user_id: userId },
          data: created,
        });
      } else {
        account = await this.prisma.stripeConnectAccount.update({
          where: { user_id: userId },
          data: viewed.snapshot,
        });
      }
    }

    if (!account) {
      throw stripeNotConfigured();
    }

    const url = await this.stripe.createOnboardingLink({
      accountId: account.stripe_account_id,
      returnUrl: urls.returnUrl,
      refreshUrl: urls.refreshUrl,
    });
    return { url };
  }
}
