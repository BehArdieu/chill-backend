import { Module } from '@nestjs/common';
import { StripeConnectApi } from './stripe-connect.api';
import { StripeConnectController } from './stripe-connect.controller';
import { StripeConnectService } from './stripe-connect.service';
import { StripePaymentApi } from './stripe-payment.api';

@Module({
  controllers: [StripeConnectController],
  providers: [StripeConnectApi, StripeConnectService, StripePaymentApi],
  exports: [StripeConnectService, StripePaymentApi],
})
export class StripeModule {}
