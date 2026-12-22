import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { bestEffort } from '../../common/utils/best-effort';
import { toNumber } from '../../common/utils/number';
import { spendGiftCard } from '../../gift-cards/gift-card-ledger';
import { applyStockDelta } from '../../inventory/stock-ledger';
import { addPoints } from '../../loyalty/loyalty-ledger';
import type { StaffOrderDto } from '../../orders/dto/order-operations.dto';
import {
  isOnlineProvider,
  OrderPaymentsService,
  STRIPE_PROVIDER,
  type PaymentSheetParams,
} from '../../payments/order-payments.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CustomerNotifierService } from '../../push/customer-notifier.service';
import { StaffNotifierService } from '../../push/staff-notifier.service';
import { sha256 } from '../auth/customer-auth-codes.service';
import { PricingService, type QuoteItemInput } from '../cart/pricing.service';
import {
  presentStoreOrder,
  STORE_ORDER_INCLUDE,
} from '../common/store-presenters';
import { StoreSettingsService } from '../common/store-settings.service';
import type { AuthenticatedCustomer } from '../common/store.types';
import { InvoicesService } from '../invoices/invoices.service';
import { parseLocale } from '../../common/i18n/locale';
import { err, invalid, t } from '../../common/i18n/translate';
import { OrderEmailService } from '../invoices/order-email.service';
import {
  CheckoutAddressDto,
  CheckoutDto,
  GuestCheckoutDto,
} from './dto/checkout.dto';

const MAX_ATTEMPTS = 3;

export const generateOrderNumber = (now = new Date()) =>
  `ORD-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(4)
    .readUInt32BE(0)
    .toString(36)
    .toUpperCase()
    .padStart(6, '0')
    .slice(-6)}`;

/** Long random secret that lets a guest open their one order. */
export const generateGuestAccessToken = () =>
  randomBytes(32).toString('base64url');

const isRetryable = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  // P2034: serialization conflict; P2002: order number collision.
  (error.code === 'P2034' || error.code === 'P2002');

export interface GuestBuyer {
  email: string;
  name: string;
  phone?: string;
  items: QuoteItemInput[];
}

/** Who is buying: a signed-in customer (their server cart), a guest, or staff on someone's behalf (lines sent along). */
export type Buyer =
  | { kind: 'customer'; customer: AuthenticatedCustomer }
  | { kind: 'guest'; guest: GuestBuyer }
  | { kind: 'staff'; staff: StaffBuyer };

/** An order staff take by phone: an existing customer or just contact details. */
export interface StaffBuyer {
  actorId: string;
  customer: { id: string; email: string } | null;
  name?: string;
  email?: string;
  phone?: string;
  items: QuoteItemInput[];
}

/** The checkout fields both kinds of buyer share. */
type CheckoutInput = Pick<
  CheckoutDto,
  | 'addressId'
  | 'shippingAddress'
  | 'billingAddress'
  | 'shippingMethodId'
  | 'paymentMethodId'
  | 'couponCode'
  | 'giftCardCode'
  | 'loyaltyPoints'
  | 'note'
>;

export interface CheckoutContext {
  requestId?: string;
  ip?: string;
  /** Accept-Language of the checkout request: the order's language. */
  acceptLanguage?: string;
}

const buyerEmail = (buyer: Buyer) => {
  if (buyer.kind === 'customer') return buyer.customer.email;
  if (buyer.kind === 'guest') return buyer.guest.email;
  return buyer.staff.customer?.email ?? buyer.staff.email;
};

const buyerCustomerId = (buyer: Buyer) => {
  if (buyer.kind === 'customer') return buyer.customer.id;
  return buyer.kind === 'staff' ? (buyer.staff.customer?.id ?? null) : null;
};

const sourceNote = {
  customer: 'Order placed from the mobile app.',
  guest: 'Order placed from the mobile app (guest checkout).',
  staff: 'Order taken by staff.',
} as const;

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
    @Optional() private readonly payments?: OrderPaymentsService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  /** Signed-in checkout of the customer's server cart. */
  async checkout(
    customer: AuthenticatedCustomer,
    dto: CheckoutDto,
    context: CheckoutContext = {},
  ) {
    // Off by default: unverified customers can shop (see docs).
    if (
      this.config?.get<string>('CHECKOUT_REQUIRES_VERIFIED_EMAIL') === 'true' &&
      customer.emailVerified === false
    ) {
      throw new ForbiddenException(err('auth.emailNotVerified'));
    }
    return this.placeOrder({ kind: 'customer', customer }, dto, context);
  }

  /**
   * Guest checkout: the lines come with the request. The response carries an
   * `accessToken` that opens this one order (/store/guest-orders/:id?token=).
   */
  async checkoutGuest(dto: GuestCheckoutDto, context: CheckoutContext = {}) {
    const guest: GuestBuyer = {
      email: dto.email.toLowerCase().trim(),
      name: dto.name.trim(),
      phone: dto.phone?.trim() || undefined,
      items: dto.items,
    };
    return this.placeOrder({ kind: 'guest', guest }, dto, context);
  }

  /** Phone or counter order: same pricing and stock rules, offline payment only. */
  async checkoutByStaff(
    dto: StaffOrderDto,
    context: CheckoutContext & { actorId: string },
  ) {
    const customer = dto.customerId
      ? await this.prisma.customer.findUnique({
          where: { id: dto.customerId },
          select: { id: true, email: true },
        })
      : null;
    if (dto.customerId && !customer)
      throw new BadRequestException(err('customer.notFound'));
    return this.placeOrder(
      {
        kind: 'staff',
        staff: {
          actorId: context.actorId,
          customer,
          name: dto.name?.trim(),
          email: dto.email?.toLowerCase().trim(),
          phone: dto.phone?.trim() || undefined,
          items: dto.items,
        },
      },
      dto,
      // The staff member's language is not the buyer's: use the store's.
      { ...context, acceptLanguage: undefined },
    );
  }

  private async placeOrder(
    buyer: Buyer,
    dto: CheckoutInput,
    context: CheckoutContext,
  ) {
    const locale = parseLocale(context.acceptLanguage);
    const accessToken =
      buyer.kind === 'guest' ? generateGuestAccessToken() : undefined;
    let order: Awaited<ReturnType<CheckoutService['place']>> | undefined;
    for (let attempt = 1; ; attempt++) {
      try {
        order = await this.prisma.$transaction(
          (tx) =>
            this.place(
              tx,
              buyer,
              dto,
              locale,
              accessToken && sha256(accessToken),
            ),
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
        ...(buyer.kind === 'staff' ? { actorId: buyer.staff.actorId } : {}),
        metadata: {
          source: buyer.kind === 'staff' ? 'staff' : 'store',
          ...(buyerCustomerId(buyer)
            ? { customerId: buyerCustomerId(buyer) }
            : { guest: true }),
        },
        requestId: context.requestId,
        ip: context.ip,
      }),
    );
    const customerId = buyerCustomerId(buyer);
    if (customerId) {
      await bestEffort(this.logger, `Notification for ${placed.number}`, () =>
        this.notifier.notify(customerId, {
          text: { key: 'orderReceived', params: { number: placed.number } },
          module: 'orders',
          targetId: placed.id,
        }),
      );
    }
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

    // Online payment: the PaymentIntent is created after commit, so Stripe
    // latency never holds the checkout transaction. If Stripe is down the
    // order stays pending with `payment: null`; the app retries with
    // POST /store/orders/:id/payment (or the guest equivalent).
    let payment: PaymentSheetParams | null = null;
    if (order.paymentProvider === STRIPE_PROVIDER && this.payments) {
      try {
        payment = await this.payments.startPayment(order.id);
      } catch (error) {
        this.logger.error(
          `Payment start failed for order ${order.number}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    // The confirmation email was queued with the order; send it in the background.
    this.emails.kick();

    return {
      ...presentStoreOrder(
        { ...order, invoice },
        await this.store.methodNames([order]),
      ),
      payment,
      ...(accessToken ? { accessToken } : {}),
    };
  }

  private async place(
    tx: Prisma.TransactionClient,
    buyer: Buyer,
    dto: CheckoutInput,
    locale: string | null = null,
    guestAccessTokenHash?: string,
  ) {
    const issues: string[] = [];
    const shippingAddress = await this.resolveAddress(tx, buyer, dto);
    if (!shippingAddress)
      issues.push('A shipping address or saved addressId is required.');

    const paymentMethod = await tx.paymentMethod.findFirst({
      where: { id: dto.paymentMethodId, active: true },
      select: { id: true, provider: true },
    });
    if (!paymentMethod)
      issues.push('The selected payment method is not available.');
    // Only the customer's own app can take a card payment.
    else if (buyer.kind === 'staff' && isOnlineProvider(paymentMethod.provider))
      issues.push('Staff orders must use an offline payment method.');

    // Re-priced inside the transaction so totals match the stock we reserve.
    const options = {
      couponCode: dto.couponCode,
      shippingMethodId: dto.shippingMethodId,
      destination: shippingAddress
        ? { country: shippingAddress.country, city: shippingAddress.city }
        : undefined,
      giftCardCode: dto.giftCardCode,
      loyaltyPoints: dto.loyaltyPoints,
      customerId: buyerCustomerId(buyer) ?? undefined,
      email: buyerEmail(buyer),
      forOrder: true,
    };
    const quote =
      buyer.kind === 'customer'
        ? await this.pricing.quote(buyer.customer.id, options, tx)
        : await this.pricing.quoteItems(
            buyer.kind === 'guest' ? buyer.guest.items : buyer.staff.items,
            options,
            tx,
          );
    const { summary } = quote;
    if (quote.items.length === 0) issues.push(t('cart.empty'));
    for (const item of quote.items.filter((line) => !line.available)) {
      issues.push(
        item.name
          ? `${item.name}: ${item.unavailableReason}`
          : `${item.unavailableReason}`,
      );
    }
    if (dto.couponCode && summary.couponError) issues.push(summary.couponError);
    if (summary.shippingError) issues.push(summary.shippingError);
    if (summary.loyaltyError) issues.push(summary.loyaltyError);
    if (summary.giftCardError) issues.push(summary.giftCardError);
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

    // Payment: methods whose provider is "stripe" are paid online through a
    // PaymentIntent (created after commit) when Stripe is configured; the
    // order waits for the webhook as paymentStatus PENDING, and is cancelled
    // if unpaid by paymentDueAt. Everything else (cash on delivery, bank
    // transfer, or Stripe not configured) behaves as before: PENDING until
    // staff mark it paid. A free order has nothing to charge.
    const online =
      isOnlineProvider(paymentMethod!.provider) &&
      Boolean(this.payments?.onlineEnabled) &&
      summary.amountDue > 0;
    const paidByGiftCard = Boolean(summary.giftCard) && summary.amountDue === 0;
    const settings = await tx.appSettings.findUnique({
      where: { singleton: true },
      select: { orderApprovalThreshold: true },
    });
    const threshold = toNumber(settings?.orderApprovalThreshold);
    const customerId = buyerCustomerId(buyer);
    const email = buyerEmail(buyer);
    const contact =
      buyer.kind === 'guest'
        ? buyer.guest
        : buyer.kind === 'staff' && !customerId
          ? buyer.staff
          : null;
    const order = await tx.order.create({
      data: {
        number,
        customerId,
        source: buyer.kind === 'staff' ? 'staff' : 'store',
        guestEmail: contact?.email,
        guestName: contact?.name,
        guestPhone: contact?.phone,
        guestAccessTokenHash,
        status: 'PENDING',
        paymentStatus: paidByGiftCard ? 'PAID' : 'PENDING',
        paidAt: paidByGiftCard ? new Date() : undefined,
        requiresApproval: threshold > 0 && summary.total >= threshold,
        giftCardId: summary.giftCard?.id,
        giftCardTotal: summary.giftCard?.amount,
        loyaltyPointsUsed: summary.loyaltyPointsUsed,
        loyaltyDiscount: summary.loyaltyDiscount,
        paymentProvider: online ? STRIPE_PROVIDER : null,
        paymentDueAt: online ? this.payments!.paymentDueAt() : null,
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
            discountTotal: item.discount ?? 0,
            costPrice: item.costPrice,
          })),
        },
        timeline: {
          create: {
            status: 'PENDING',
            note: sourceNote[buyer.kind],
            actorId: buyer.kind === 'staff' ? buyer.staff.actorId : undefined,
            // Marks that this order took stock out, so cancellation/refund
            // knows it must return it (see OrdersService.restock).
            metadata: {
              source: buyer.kind === 'staff' ? 'staff' : 'store',
              stockReserved: true,
              guest: buyer.kind === 'guest',
            },
          },
        },
      },
      include: STORE_ORDER_INCLUDE,
    });

    if (summary.coupon) {
      await tx.couponRedemption.create({
        data: {
          couponId: summary.coupon.id,
          orderId: order.id,
          customerId,
          email: email ?? '',
        },
      });
    }
    if (
      summary.giftCard &&
      !(await spendGiftCard(
        tx,
        summary.giftCard.id,
        summary.giftCard.amount,
        order.id,
      ))
    ) {
      throw new BadRequestException(
        invalid([t('giftCard.invalid')], 'errors.checkoutFailed'),
      );
    }
    if (customerId && summary.loyaltyPointsUsed > 0) {
      await addPoints(tx, {
        customerId,
        orderId: order.id,
        type: 'redeem',
        points: -summary.loyaltyPointsUsed,
        note: number,
        key: `redeem:${order.id}`,
      });
    }

    if (buyer.kind === 'customer') {
      await tx.cartItem.deleteMany({
        where: { customerId: buyer.customer.id },
      });
    }
    // Committed with the order: exactly one confirmation per order, and it
    // survives a crash right after checkout.
    if (email) await this.emails.enqueueOrderConfirmation(tx, order.id, email);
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
    requiresApproval: boolean;
    grandTotal: unknown;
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
    if (order.requiresApproval) {
      const settings = await this.store.settings();
      await this.staff.notify({
        text: {
          key: 'approvalNeeded',
          params: {
            number: order.number,
            amount: `${toNumber(order.grandTotal).toFixed(2)} ${settings?.currency ?? 'EUR'}`,
          },
        },
        module: 'orders',
        targetId: order.id,
        audience: { module: 'orders', action: 'approve' },
      });
    }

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
    buyer: Buyer,
    dto: CheckoutInput,
  ): Promise<CheckoutAddressDto | null> {
    if (dto.addressId && buyer.kind === 'customer') {
      const saved = await tx.customerAddress.findFirst({
        where: { id: dto.addressId, customerId: buyer.customer.id },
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
