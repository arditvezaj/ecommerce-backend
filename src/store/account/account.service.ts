import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomInt } from 'crypto';
import { err } from '../../common/i18n/translate';
import { toNumber } from '../../common/utils/number';
import { hashGiftCardCode } from '../../gift-cards/gift-card-ledger';
import { PrismaService } from '../../prisma/prisma.service';
import { CartService } from '../cart/cart.service';
import { CatalogService } from '../catalog/catalog.service';
import { effectivePrice } from '../common/store-presenters';
import type { CreateStockAlertDto } from './account.dto';

const KEEP_VIEWS = 50;
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Extras of a signed-in customer: alerts, history, points, gift cards, data export. */
@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly cart: CartService,
  ) {}

  // --------------------------------------------------------- stock alerts

  async alerts(customerId: string) {
    const rows = await this.prisma.stockAlert.findMany({
      where: { customerId, notifiedAt: null },
      include: { variant: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const products = await this.catalog.productsInOrder([
      ...new Set(rows.map((row) => row.productId)),
    ]);
    return rows.map((row) => ({
      id: row.id,
      type: row.type.toLowerCase(),
      productId: row.productId,
      variantId: row.variantId,
      variantName: row.variant?.name ?? null,
      createdAt: row.createdAt,
      product: products.find((product) => product.id === row.productId) ?? null,
    }));
  }

  async createAlert(customerId: string, dto: CreateStockAlertDto) {
    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, status: 'ACTIVE' },
      include: { variants: true },
    });
    if (!product) throw new NotFoundException(err('product.notFound'));
    const variant = dto.variantId
      ? product.variants.find((row) => row.id === dto.variantId)
      : undefined;
    if (dto.variantId && !variant)
      throw new BadRequestException(err('cart.optionMismatch'));
    const type = dto.type === 'price_drop' ? 'PRICE_DROP' : 'BACK_IN_STOCK';
    if (type === 'BACK_IN_STOCK' && isInStock(product, variant))
      throw new ConflictException(err('alert.notNeeded'));
    const key = {
      customerId,
      productId: product.id,
      variantId: variant?.id ?? null,
      type,
    } as const;
    const existing = await this.prisma.stockAlert.findFirst({
      where: { ...key, notifiedAt: null },
      select: { id: true },
    });
    const { id } =
      existing ??
      (await this.prisma.stockAlert.create({
        data: {
          ...key,
          price: variant?.price ?? effectivePrice(product),
        },
        select: { id: true },
      }));
    return {
      id,
      type: dto.type,
      productId: product.id,
      variantId: variant?.id ?? null,
    };
  }

  async deleteAlert(customerId: string, id: string) {
    await this.prisma.stockAlert.deleteMany({ where: { id, customerId } });
    return { success: true };
  }

  // ------------------------------------------------------ recently viewed

  async recordView(customerId: string, productId: string) {
    await this.catalog.ensureActiveProduct(productId);
    await this.prisma.productView.upsert({
      where: { customerId_productId: { customerId, productId } },
      create: { customerId, productId },
      update: { viewedAt: new Date() },
    });
    const old = await this.prisma.productView.findMany({
      where: { customerId },
      orderBy: { viewedAt: 'desc' },
      skip: KEEP_VIEWS,
      select: { id: true },
    });
    if (old.length) {
      await this.prisma.productView.deleteMany({
        where: { id: { in: old.map((row) => row.id) } },
      });
    }
    return { success: true };
  }

  async recentlyViewed(customerId: string) {
    const rows = await this.prisma.productView.findMany({
      where: { customerId },
      orderBy: { viewedAt: 'desc' },
      take: 20,
      select: { productId: true },
    });
    return this.catalog.productsInOrder(rows.map((row) => row.productId));
  }

  /** Puts an earlier order's products in the cart; `skipped` lists what can't be bought. */
  async reorder(customerId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException(err('order.notFound'));
    return this.cart.merge(
      customerId,
      order.items.flatMap((item) =>
        item.productId
          ? [
              {
                productId: item.productId,
                variantId: item.variantId ?? undefined,
                quantity: item.quantity,
              },
            ]
          : [],
      ),
    );
  }

  // -------------------------------------------------- points and gift cards

  async loyalty(customerId: string) {
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
    });
    const [customer, history, referrals] = await Promise.all([
      this.prisma.customer.findUniqueOrThrow({
        where: { id: customerId },
        select: { loyaltyPoints: true },
      }),
      this.prisma.loyaltyTransaction.findMany({
        where: { customerId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          type: true,
          points: true,
          note: true,
          orderId: true,
          createdAt: true,
        },
      }),
      this.prisma.customer.count({ where: { referredById: customerId } }),
    ]);
    const pointValue = toNumber(settings?.loyaltyPointValue);
    return {
      enabled: settings?.loyaltyEnabled ?? false,
      points: customer.loyaltyPoints,
      pointValue,
      value: Math.floor(customer.loyaltyPoints * pointValue * 100) / 100,
      pointsPerUnit: settings?.loyaltyPointsPerUnit ?? 0,
      referralCode: await this.referralCode(customerId),
      referralPoints: settings?.referralPoints ?? 0,
      referrals,
      history,
    };
  }

  /** Created the first time the customer opens the page. */
  private async referralCode(customerId: string) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { referralCode } = await this.prisma.customer.findUniqueOrThrow({
        where: { id: customerId },
        select: { referralCode: true },
      });
      if (referralCode) return referralCode;
      const code = Array.from(
        { length: 8 },
        () => CODE_LETTERS[randomInt(CODE_LETTERS.length)],
      ).join('');
      try {
        await this.prisma.customer.updateMany({
          where: { id: customerId, referralCode: null },
          data: { referralCode: code },
        });
      } catch (error) {
        const taken =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002';
        if (!taken) throw error;
      }
    }
    return null;
  }

  async giftCardBalance(code: string) {
    const card = await this.prisma.giftCard.findUnique({
      where: { codeHash: hashGiftCardCode(code) },
    });
    if (
      !card?.active ||
      (card.expiresAt !== null && card.expiresAt <= new Date())
    )
      throw new NotFoundException(err('giftCard.invalid'));
    return {
      last4: card.last4,
      balance: toNumber(card.balance),
      expiresAt: card.expiresAt,
    };
  }

  // --------------------------------------------------- consent and privacy

  async acceptTerms(customerId: string, version: number) {
    const customer = await this.prisma.customer.update({
      where: { id: customerId },
      data: { termsAcceptedAt: new Date(), termsVersion: version },
      select: { termsAcceptedAt: true, termsVersion: true },
    });
    return customer;
  }

  /** Everything stored about the customer, as they may ask for under the GDPR. */
  async export(customerId: string) {
    const data = await this.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
      omit: { passwordHash: true, stripeCustomerId: true },
      include: {
        addresses: true,
        orders: {
          omit: {
            internalNotes: true,
            guestAccessTokenHash: true,
            paymentIntentId: true,
          },
          include: {
            items: { omit: { costPrice: true } },
            shipments: { omit: { createdById: true } },
            refunds: {
              select: {
                amount: true,
                status: true,
                reason: true,
                creditNoteNumber: true,
                createdAt: true,
              },
            },
          },
        },
        returns: { include: { items: true } },
        reviews: true,
        wishlistItems: true,
        cartItems: true,
        stockAlerts: true,
        productViews: true,
        loyaltyEntries: true,
        tickets: { include: { messages: true } },
        identities: { select: { provider: true, createdAt: true } },
        pushTokens: {
          select: { platform: true, locale: true, createdAt: true },
        },
      },
    });
    const notifications = await this.prisma.notification.findMany({
      where: { customerId },
      select: { title: true, body: true, createdAt: true, readAt: true },
    });
    return { exportedAt: new Date(), customer: data, notifications };
  }
}

export const isInStock = (
  product: { trackInventory: boolean; stock: number; availability: string },
  variant?: { stock: number } | null,
) =>
  product.availability !== 'UNAVAILABLE' &&
  (!product.trackInventory || (variant ? variant.stock : product.stock) > 0);
