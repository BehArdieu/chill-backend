import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe = require('stripe');
import { rejectPublishableSecret, stripeNotConfigured, stripeUnavailable } from './stripe-connect.errors';
import { destinationRefundFlags, paymentIntentAlreadyCanceled } from './ticket-refund';
import { PaymentIntentView } from './ticket-payment';

export type StripePayments = {
  isConfigured(): boolean;
  publishableKey(): string | null;
  applicationFeeBpsRaw(): string | undefined;
  createCustomer(input: { userId: string; email: string | null }): Promise<string>;
  createPaymentIntent(input: {
    amountCents: number;
    currency: string;
    customerId: string;
    destinationAccountId: string;
    applicationFeeCents: number;
    ticketId: string;
    eventId: string;
    userId: string;
    idempotencyKey: string;
  }): Promise<{ id: string; client_secret: string }>;
  retrievePaymentIntent(id: string): Promise<PaymentIntentView>;
  createEphemeralKey(customerId: string): Promise<string>;
};

@Injectable()
export class StripePaymentApi implements StripePayments {
  private client: Stripe | null = null;

  constructor(private config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.secret()) && Boolean(this.publishableKey());
  }

  hasSecretKey(): boolean {
    return Boolean(this.secret());
  }

  publishableKey(): string | null {
    const value = this.config.get<string>('STRIPE_PUBLISHABLE_KEY')?.trim();
    return value || null;
  }

  applicationFeeBpsRaw(): string | undefined {
    return this.config.get<string>('STRIPE_APPLICATION_FEE_BPS');
  }

  async createCustomer(input: { userId: string; email: string | null }): Promise<string> {
    try {
      const customer = await this.sdk().customers.create({
        email: input.email ?? undefined,
        metadata: { chill_user_id: input.userId },
      });
      return customer.id;
    } catch (error) {
      throw stripeUnavailable(error, 'createCustomer');
    }
  }

  async createPaymentIntent(input: {
    amountCents: number;
    currency: string;
    customerId: string;
    destinationAccountId: string;
    applicationFeeCents: number;
    ticketId: string;
    eventId: string;
    userId: string;
    idempotencyKey: string;
  }): Promise<{ id: string; client_secret: string }> {
    try {
      const intent = await this.sdk().paymentIntents.create(
        {
          amount: input.amountCents,
          currency: input.currency.toLowerCase(),
          customer: input.customerId,
          automatic_payment_methods: { enabled: true },
          ...(input.applicationFeeCents > 0
            ? { application_fee_amount: input.applicationFeeCents }
            : {}),
          transfer_data: { destination: input.destinationAccountId },
          metadata: {
            chill_ticket_id: input.ticketId,
            chill_event_id: input.eventId,
            chill_user_id: input.userId,
          },
        },
        { idempotencyKey: input.idempotencyKey },
      );
      if (!intent.client_secret) {
        throw stripeUnavailable(new Error('missing_client_secret'), 'createPaymentIntent');
      }
      return { id: intent.id, client_secret: intent.client_secret };
    } catch (error) {
      throw stripeUnavailable(error, 'createPaymentIntent');
    }
  }

  async retrievePaymentIntent(id: string): Promise<PaymentIntentView> {
    try {
      const intent = await this.sdk().paymentIntents.retrieve(id);
      return {
        id: intent.id,
        status: intent.status,
        amount: intent.amount,
        currency: intent.currency,
        client_secret: intent.client_secret ?? null,
      };
    } catch (error) {
      throw stripeUnavailable(error, 'retrievePaymentIntent');
    }
  }

  async refundDestinationCharge(input: {
    paymentIntentId: string;
    idempotencyKey: string;
  }): Promise<string> {
    try {
      const stripe = this.secretClient();
      const intent = await stripe.paymentIntents.retrieve(input.paymentIntentId);
      const refund = await stripe.refunds.create({
        payment_intent: input.paymentIntentId,
        reason: 'requested_by_customer',
        ...destinationRefundFlags(intent.application_fee_amount ?? 0),
      }, { idempotencyKey: input.idempotencyKey });
      return refund.id;
    } catch (error) {
      throw stripeUnavailable(error, 'refundDestinationCharge');
    }
  }

  async cancelOpenPaymentIntent(paymentIntentId: string, idempotencyKey: string): Promise<void> {
    try {
      await this.secretClient().paymentIntents.cancel(
        paymentIntentId,
        {},
        { idempotencyKey },
      );
    } catch (error) {
      if (paymentIntentAlreadyCanceled(error)) {
        return;
      }
      throw stripeUnavailable(error, 'cancelOpenPaymentIntent');
    }
  }

  async createEphemeralKey(customerId: string): Promise<string> {
    try {
      const key = await this.sdk().ephemeralKeys.create(
        { customer: customerId },
        { apiVersion: Stripe.API_VERSION },
      );
      if (!key.secret) {
        throw stripeUnavailable(new Error('missing_ephemeral_secret'), 'createEphemeralKey');
      }
      return key.secret;
    } catch (error) {
      throw stripeUnavailable(error, 'createEphemeralKey');
    }
  }

  private secret(): string | undefined {
    const value = this.config.get<string>('STRIPE_SECRET_KEY')?.trim();
    return value || undefined;
  }

  private secretClient(): Stripe {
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

  private sdk(): Stripe {
    if (!this.publishableKey()) {
      throw stripeNotConfigured();
    }
    return this.secretClient();
  }

  protected createClient(secretKey: string): Stripe {
    return new Stripe(secretKey);
  }
}
