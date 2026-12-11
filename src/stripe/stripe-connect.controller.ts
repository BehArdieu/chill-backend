import { Controller, Get, Redirect } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { connectAppUrl } from './stripe-connect';

@ApiExcludeController()
@Controller('stripe/connect')
export class StripeConnectController {
  constructor(private config: ConfigService) {}

  @Get('return')
  @Redirect(connectAppUrl(undefined, 'return'), 302)
  returnToApp() {
    return { url: this.appUrl('return'), statusCode: 302 };
  }

  @Get('refresh')
  @Redirect(connectAppUrl(undefined, 'refresh'), 302)
  refreshOnboarding() {
    return { url: this.appUrl('refresh'), statusCode: 302 };
  }

  private appUrl(kind: 'return' | 'refresh'): string {
    return connectAppUrl(this.config.get<string>('STRIPE_CONNECT_DEEP_LINK'), kind);
  }
}
