import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { bestEffort } from '../../common/utils/best-effort';
import { applyStockDelta } from '../../inventory/stock-ledger';
import { PrismaService } from '../../prisma/prisma.service';
import { CustomerNotifierService } from '../../push/customer-notifier.service';
import { StaffNotifierService } from '../../push/staff-notifier.service';
import { PricingService } from '../cart/pricing.service';
import {
  presentStoreOrder,
  STORE_ORDER_INCLUDE,
} from '../common/store-presenters';
import { StoreSettingsService } from '../common/store-settings.service';
import type { AuthenticatedCustomer } from '../common/store.types';
import { InvoicesService } from '../invoices/invoices.service';
import { parseLocale } from '../../common/i18n/locale';
import { invalid, t } from '../../common/i18n/translate';
import { OrderEmailService } from '../invoices/order-email.service';
import { CheckoutAddressDto, CheckoutDto } from './dto/checkout.dto';

const MAX_ATTEMPTS = 3;

export const generateOrderNumber = (now = new Date()) =>
  `ORD-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(4)
    .readUInt32BE(0)
    .toString(36)
    .toUpperCase()
    .padStart(6, '0')
    .slice(-6)}`;

const isRetryable = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  // P2034: serialization conflict; P2002: order number collision.
  (error.code === 'P2034' || error.code === 'P2002');

@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly audit: AuditLogsService,
    private readonly notifier: CustomerNotifierService,
    private readonly store: StoreSettingsService,
    private readonly invoices: InvoicesService,
    private readonly emails: OrderEmailService,
    @Optional() private readonly staff?: StaffNotifierService,
  ) {}

  async checkout(
    customer: AuthenticatedCustomer,
    dto: CheckoutDto,
    context: {
      requestId?: string;
      ip?: string;
      /** Accept-Language of the checkout request: the order's language. */
      acceptLanguage?: string;
    } = {},
  ) {
    const locale = parseLocale(context.acceptLanguage);
    let order: Awaited<ReturnType<CheckoutService['place']>> | undefined;
    for (let attempt = 1; ; attempt++) {
      try {
        order = await this.prisma.$transaction(
          (tx) => this.place(tx, customer, dto, locale),
          {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            timeout: 15_000,
          },
        );
        break;
      } catch (error) {
        if (attempt < MAX_ATTEMPTS && isRetryable(error)) continue;
        throw error;
      }
    }

    // The order is committed: nothing below may turn it into an error.
    const placed = order;
    await bestEffort(this.logger, `Audit of order ${placed.number}`, () =>
      this.audit.write({
        action: 'create',
        module: 'orders',
        targetId: placed.id,
        targetLabel: placed.number,
        metadata: { source: 'store', customerId: customer.id },
        requestId: context.requestId,
        ip: context.ip,
      }),
    );
    await bestEffort(this.logger, `Notification for ${placed.number}`, () =>
      this.notifier.notify(customer.id, {
        text: { key: 'orderReceived', params: { number: placed.number } },
        module: 'orders',
        targetId: placed.id,
      }),
    );
    // Not awaited: staff alerts must not slow the customer's checkout.
    void bestEffort(this.logger, `Staff alerts for ${placed.number}`, () =>
      this.alertStaff(placed),
    );

    // Issued right after commit, outside the checkout transaction, so the
    // counter lock never makes checkouts conflict. A failure here does not
    // fail the order: the email job and the download issue it on demand.
    let invoice: { number: string; issuedAt: Date } | null = null;
    try {
      invoice = await this.invoices.issue(order.id);
    } catch (error) {
      this.logger.error(
        `Invoice issue failed for order ${order.number}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    // The confirmation email was queued with the order; send it in the background.
    this.emails.kick();

    return presentStoreOrder(
      { ...order, invoice },
      await this.store.methodNames([order]),
    );
  }

  private async place(
    tx: Prisma.TransactionClient,
    customer: AuthenticatedCustomer,
    dto: CheckoutDto,
    locale: string | null = null,
  ) {
    const issues: string[] = [];
    const shippingAddress = await this.resolveAddress(tx, customer.id, dto);
    if (!shippingAddress)
      issues.push('A shipping address or saved addressId is required.');

    const paymentMethod = await tx.paymentMethod.findFirst({
      where: { id: dto.paymentMethodId, active: true },
      select: { id: true },
    });
    if (!paymentMethod)
      issues.push('The selected payment method is not available.');

    // Re-priced inside the transaction so totals match the stock we reserve.
    const quote = await this.pricing.quote(
      customer.id,
      { couponCode: dto.couponCode, shippingMethodId: dto.shippingMethodId },
      tx,
    );
    const { summary } = quote;
    if (quote.items.length === 0) issues.push(t('cart.empty'));
    for (const item of quote.items.filter((line) => !line.available)) {
      issues.push(`${item.name}: ${item.unavailableReason}`);
    }
    if (dto.couponCode && summary.couponError) issues.push(summary.couponError);
    if (summary.shippingError) issues.push(summary.shippingError);
    if (issues.length) {
      throw new BadRequestException(invalid(issues, 'errors.checkoutFailed'));
    }

    const number = generateOrderNumber();
    for (const item of quote.items) {
      await applyStockDelta(tx, {
        productId: item.productId,
        variantId: item.variantId,
        delta: -item.quantity,
        type: 'SALE',
        preventNegative: true,
        reason: 'order',
        note: number,
      });
    }

    if (summary.coupon) {
      const claimed = await tx.coupon.updateMany({
        where: {
          id: summary.coupon.id,
          active: true,
          ...(summary.coupon.usageLimit !== null
            ? { usageCount: { lt: summary.coupon.usageLimit } }
            : {}),
        },
        data: { usageCount: { increment: 1 } },
      });
      if (claimed.count === 0) {
        throw new BadRequestException(
          invalid([t('coupon.usageLimit')], 'errors.checkoutFailed'),
        );
      }
    }

    // Payment capture extension point: no gateway is integrated yet, so the
    // order starts PENDING/PENDING. A provider integration would create a
    // payment intent here (or right after commit) using paymentMethod.id and
    // move paymentStatus to PAID from its webhook.
    const order = await tx.order.create({
      data: {
        number,
        customerId: customer.id,
        status: 'PENDING',
        paymentStatus: 'PENDING',
        subtotal: summary.subtotal,
        discountTotal: summary.discountTotal,
        taxTotal: summary.taxTotal,
        shippingTotal: summary.shippingTotal,
        grandTotal: summary.total,
        shippingAddress: shippingAddress as unknown as Prisma.InputJsonValue,
        billingAddress: (dto.billingAddress ??
          shippingAddress) as unknown as Prisma.InputJsonValue,
        couponCode: summary.coupon?.code,
        customerNote: dto.note?.trim() || undefined,
        shippingMethodId: dto.shippingMethodId,
        paymentMethodId: paymentMethod!.id,
        locale,
        items: {
          create: quote.items.map((item) => ({
            productId: item.productId,
            variantId: item.variantId,
            name: item.variantName
              ? `${item.name} (${item.variantName})`
              : item.name,
            sku: item.sku,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            taxRate: item.taxRate,
            totalPrice: item.lineTotal,
          })),
        },
        timeline: {
          create: {
            status: 'PENDING',
            note: 'Order placed from the mobile app.',
            // Marks that this order took stock out, so cancellation/refund
            // knows it must return it (see OrdersService.restock).
            metadata: { source: 'store', stockReserved: true },
          },
        },
      },
      include: STORE_ORDER_INCLUDE,
    });

    await tx.cartItem.deleteMany({ where: { customerId: customer.id } });
    // Committed with the order: exactly one confirmation per order, and it
    // survives a crash right after checkout.
    await this.emails.enqueueOrderConfirmation(tx, order.id, customer.email);
    return order;
  }

  /**
   * Tells fulfillment staff about the new order, and inventory staff about
   * any product this order pushed to or below its low-stock threshold (only
   * on the crossing, so each product alerts once per dip).
   */
  private async alertStaff(order: {
    id: string;
    number: string;
    items: Array<{ productId: string | null; quantity: number }>;
  }) {
    if (!this.staff) return;
    await this.staff.notify({
      text: {
        key: 'newOrder',
        params: { number: order.number, count: order.items.length },
      },
      module: 'orders',
      targetId: order.id,
      audience: { module: 'orders', action: 'update' },
    });

    const sold = new Map<string, number>();
    for (const item of order.items) {
      if (!item.productId) continue;
      sold.set(item.productId, (sold.get(item.productId) ?? 0) + item.quantity);
    }
    if (!sold.size) return;
    const products = await this.prisma.product.findMany({
      where: { id: { in: [...sold.keys()] }, trackInventory: true },
      select: { id: true, name: true, stock: true, lowStockThreshold: true },
    });
    for (const product of products) {
      const before = product.stock + (sold.get(product.id) ?? 0);
      if (
        product.stock <= product.lowStockThreshold &&
        before > product.lowStockThreshold
      ) {
        await this.staff.notify({
          text:
            product.stock <= 0
              ? { key: 'outOfStock', params: { name: product.name } }
              : {
                  key: 'lowStock',
                  params: { name: product.name, count: product.stock },
                },
          module: 'inventory',
          targetId: product.id,
          audience: { module: 'inventory', action: 'update' },
        });
      }
    }
  }

  private async resolveAddress(
    tx: Prisma.TransactionClient,
    customerId: string,
    dto: CheckoutDto,
  ): Promise<CheckoutAddressDto | null> {
    if (dto.addressId) {
      const saved = await tx.customerAddress.findFirst({
        where: { id: dto.addressId, customerId },
      });
      if (!saved) return null;
      return {
        name: saved.name,
        phone: saved.phone ?? undefined,
        line1: saved.line1,
        line2: saved.line2 ?? undefined,
        city: saved.city,
        region: saved.region ?? undefined,
        postalCode: saved.postalCode ?? undefined,
        country: saved.country,
      };
    }
    return dto.shippingAddress ? { ...dto.shippingAddress } : null;
  }
}
