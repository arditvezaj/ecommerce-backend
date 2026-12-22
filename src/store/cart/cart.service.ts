import {
  BadRequestException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AddCartItemDto,
  CartQuoteQueryDto,
  quoteOptions,
} from './dto/cart.dto';
import { MAX_LINE_QUANTITY, PricingService } from './pricing.service';
import { err } from '../../common/i18n/translate';

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  get(customerId: string, options: CartQuoteQueryDto = {}) {
    return this.pricing.quote(customerId, quoteOptions(options));
  }

  async addItem(customerId: string, dto: AddCartItemDto) {
    await this.add(customerId, dto);
    return this.pricing.quote(customerId);
  }

  async updateItem(customerId: string, itemId: string, quantity: number) {
    const item = await this.ownItem(customerId, itemId);
    await this.ensureStock(item.productId, item.variantId, quantity);
    await this.prisma.cartItem.update({
      where: { id: item.id },
      data: { quantity },
    });
    return this.pricing.quote(customerId);
  }

  async removeItem(customerId: string, itemId: string) {
    const item = await this.ownItem(customerId, itemId);
    await this.prisma.cartItem.delete({ where: { id: item.id } });
    return this.pricing.quote(customerId);
  }

  async clear(customerId: string) {
    await this.prisma.cartItem.deleteMany({ where: { customerId } });
    return this.pricing.quote(customerId);
  }

  /** Merges a guest (on-device) cart after sign-in; unavailable lines are reported, not fatal. */
  async merge(customerId: string, items: AddCartItemDto[]) {
    const skipped: Array<{
      productId: string;
      variantId: string | null;
      reason: string;
    }> = [];
    for (const item of items) {
      try {
        await this.add(customerId, item, true);
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        skipped.push({
          productId: item.productId,
          variantId: item.variantId ?? null,
          reason: error.message,
        });
      }
    }
    return { ...(await this.pricing.quote(customerId)), skipped };
  }

  async validateCoupon(customerId: string, code: string) {
    const quote = await this.pricing.quote(customerId, { couponCode: code });
    const { coupon, couponError, discountTotal } = quote.summary;
    return {
      valid: Boolean(coupon) && !couponError,
      coupon: coupon
        ? {
            code: coupon.code,
            type: coupon.type.toLowerCase(),
            value: coupon.value,
          }
        : null,
      discountTotal: coupon ? discountTotal : 0,
      reason: couponError ?? null,
    };
  }

  /**
   * Adds a line or increases an existing one. When merging, quantities are
   * clamped to available stock instead of rejected.
   */
  private async add(customerId: string, dto: AddCartItemDto, clamp = false) {
    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, status: 'ACTIVE' },
      include: { _count: { select: { variants: true } } },
    });
    if (!product) throw new NotFoundException(err('product.notFound'));
    if (product.availability === 'UNAVAILABLE') {
      throw new BadRequestException(err('cart.productUnavailable'));
    }
    if (product._count.variants > 0 && !dto.variantId) {
      throw new BadRequestException(err('cart.chooseProductOption'));
    }
    if (dto.variantId) {
      const variant = await this.prisma.productVariant.findUnique({
        where: { id: dto.variantId },
        select: { productId: true },
      });
      if (!variant || variant.productId !== product.id) {
        throw new BadRequestException(err('cart.optionMismatch'));
      }
    }
    const variantId = dto.variantId ?? null;
    const existing = await this.prisma.cartItem.findFirst({
      where: { customerId, productId: product.id, variantId },
    });
    let quantity = Math.min(
      (existing?.quantity ?? 0) + dto.quantity,
      MAX_LINE_QUANTITY,
    );
    if (clamp) {
      const available = await this.availableStock(product.id, variantId);
      if (available === 0)
        throw new BadRequestException(err('cart.outOfStock'));
      quantity = Math.min(quantity, available);
    } else {
      await this.ensureStock(product.id, variantId, quantity);
    }

    if (existing) {
      await this.prisma.cartItem.update({
        where: { id: existing.id },
        data: { quantity },
      });
    } else {
      await this.prisma.cartItem.create({
        data: { customerId, productId: product.id, variantId, quantity },
      });
    }
  }

  private async ensureStock(
    productId: string,
    variantId: string | null,
    quantity: number,
  ) {
    const available = await this.availableStock(productId, variantId);
    if (quantity > available) {
      throw new BadRequestException(
        available === 0
          ? err('cart.outOfStock')
          : err('cart.onlyLeft', { count: available }),
      );
    }
  }

  private async availableStock(productId: string, variantId: string | null) {
    const product = await this.prisma.product.findUniqueOrThrow({
      where: { id: productId },
      select: { stock: true, trackInventory: true },
    });
    if (!product.trackInventory) return MAX_LINE_QUANTITY;
    if (!variantId) return Math.max(0, product.stock);
    const variant = await this.prisma.productVariant.findUniqueOrThrow({
      where: { id: variantId },
      select: { stock: true },
    });
    return Math.max(0, variant.stock);
  }

  private async ownItem(customerId: string, itemId: string) {
    const item = await this.prisma.cartItem.findFirst({
      where: { id: itemId, customerId },
    });
    if (!item) throw new NotFoundException(err('cart.itemNotFound'));
    return item;
  }
}
