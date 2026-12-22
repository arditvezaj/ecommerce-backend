import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Optional,
  Post,
  Req,
  ServiceUnavailableException,
  type RawBodyRequest,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { err } from '../common/i18n/translate';
import { RefundsService } from '../orders/refunds.service';
import { OrderPaymentsService } from './order-payments.service';
import { StripeGateway, type StripeEvent } from './stripe.gateway';

/**
 * Stripe → API. No auth: the Stripe-Signature header is verified against the
 * raw request body with STRIPE_WEBHOOK_SECRET. Answers 200 for every valid
 * event (including duplicates and types we don't use) so Stripe stops
 * retrying; 400 for a bad signature; 5xx only when applying failed, so
 * Stripe redelivers.
 */
@ApiTags('store-payments')
@Controller('store/payments/stripe')
export class StripeWebhookController {
  private readonly logger = new Logger(StripeWebhookController.name);

  constructor(
    private readonly gateway: StripeGateway,
    private readonly payments: OrderPaymentsService,
    @Optional() private readonly refunds?: RefundsService,
  ) {}

  @Post('webhook')
  @HttpCode(200)
  @SkipThrottle()
  @ApiHeader({ name: 'stripe-signature', required: true })
  @ApiOkResponse({
    description:
      'Server-to-server endpoint for Stripe, not for the app. { received, duplicate?, ignored? }',
  })
  async webhook(
    @Req() request: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ) {
    if (!this.gateway.webhookConfigured) {
      throw new ServiceUnavailableException(err('payment.unavailable'));
    }
    if (!signature || !request.rawBody) {
      throw new BadRequestException(err('payment.webhookInvalid'));
    }
    let event: StripeEvent;
    try {
      event = this.gateway.constructEvent(request.rawBody, signature);
    } catch (error) {
      this.logger.warn(
        `Rejected Stripe webhook: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadRequestException(err('payment.webhookInvalid'));
    }
    if (event.type === 'refund.created' && this.refunds) {
      const applied = await this.refunds.recordExternal(event.data.object);
      return { received: true, ignored: !applied };
    }
    return this.payments.handleEvent(event);
  }
}
