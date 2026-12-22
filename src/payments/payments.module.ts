import { Global, Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { RefundsService } from '../orders/refunds.service';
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
  imports: [AuditLogsModule],
  providers: [
    StripeGateway,
    OrderPaymentsService,
    UnpaidOrdersService,
    RefundsService,
  ],
  exports: [StripeGateway, OrderPaymentsService, RefundsService],
})
export class PaymentsModule {}
