import { Module } from '@nestjs/common';
import { StripeConnectApi } from './stripe-connect.api';
import { StripeConnectController } from './stripe-connect.controller';
import { StripeConnectService } from './stripe-connect.service';
import { StripePaymentApi } from './stripe-payment.api';
import { StripeWebhookController } from './stripe-webhook.controller';
import { StripeWebhookService } from './stripe-webhook.service';

@Module({
  controllers: [StripeConnectController, StripeWebhookController],
  providers: [StripeConnectApi, StripeConnectService, StripePaymentApi, StripeWebhookService],
  exports: [StripeConnectService, StripePaymentApi],
})
export class StripeModule {}
