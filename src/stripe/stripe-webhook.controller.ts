import { Controller, Headers, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request } from 'express';
import { StripeWebhookService } from './stripe-webhook.service';

@ApiExcludeController()
@Controller('stripe')
export class StripeWebhookController {
  constructor(private webhooks: StripeWebhookService) {}

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  async webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string | string[],
  ) {
    const header = Array.isArray(signature) ? signature[0] : signature;
    await this.webhooks.receive(req.rawBody, header);
    return { received: true };
  }
}
