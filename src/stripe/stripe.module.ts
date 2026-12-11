import { Module } from '@nestjs/common';
import { StripeConnectApi } from './stripe-connect.api';
import { StripeConnectController } from './stripe-connect.controller';
import { StripeConnectService } from './stripe-connect.service';

@Module({
  controllers: [StripeConnectController],
  providers: [StripeConnectApi, StripeConnectService],
  exports: [StripeConnectService],
})
export class StripeModule {}
