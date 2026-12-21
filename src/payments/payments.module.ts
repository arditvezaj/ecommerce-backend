import { Global, Module } from '@nestjs/common';
import { OrderPaymentsService } from './order-payments.service';
import { StripeWebhookController } from './stripe-webhook.controller';
import { StripeGateway } from './stripe.gateway';
import { UnpaidOrdersService } from './unpaid-orders.service';

/**
 * Online card payments (Stripe). Global so checkout (store) and staff
 * refunds/cancellations (orders) share one implementation.
 */
@Global()
@Module({
  controllers: [StripeWebhookController],
  providers: [StripeGateway, OrderPaymentsService, UnpaidOrdersService],
  exports: [StripeGateway, OrderPaymentsService],
})
export class PaymentsModule {}
