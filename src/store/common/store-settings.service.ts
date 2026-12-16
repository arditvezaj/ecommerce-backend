import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Read-only access to store-wide settings needed by the storefront. */
@Injectable()
export class StoreSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async settings() {
    return this.prisma.appSettings.findUnique({ where: { singleton: true } });
  }

  async currency() {
    return (await this.settings())?.currency ?? 'USD';
  }

  /** Average rating and approved review count per product, in one query. */
  async ratings(productIds: string[]) {
    const map = new Map<string, { average: number; count: number }>();
    if (!productIds.length) return map;
    const rows = await this.prisma.review.groupBy({
      by: ['productId'],
      where: { productId: { in: productIds }, status: 'APPROVED' },
      _avg: { rating: true },
      _count: { _all: true },
    });
    for (const row of rows) {
      if (!row.productId) continue;
      map.set(row.productId, {
        average: Math.round((row._avg.rating ?? 0) * 10) / 10,
        count: row._count._all,
      });
    }
    return map;
  }

  /** Shipping/payment method names for a set of orders (no N+1). */
  async methodNames(
    orders: Array<{
      shippingMethodId?: string | null;
      paymentMethodId?: string | null;
    }>,
  ) {
    const shippingIds = [
      ...new Set(orders.map((o) => o.shippingMethodId).filter(Boolean)),
    ] as string[];
    const paymentIds = [
      ...new Set(orders.map((o) => o.paymentMethodId).filter(Boolean)),
    ] as string[];
    const none = Promise.resolve([] as Array<{ id: string; name: string }>);
    const [shipping, payment] = await Promise.all([
      shippingIds.length
        ? this.prisma.shippingMethod.findMany({
            where: { id: { in: shippingIds } },
            select: { id: true, name: true },
          })
        : none,
      paymentIds.length
        ? this.prisma.paymentMethod.findMany({
            where: { id: { in: paymentIds } },
            select: { id: true, name: true },
          })
        : none,
    ]);
    return {
      shipping: new Map<string, string>(shipping.map((m) => [m.id, m.name])),
      payment: new Map<string, string>(payment.map((m) => [m.id, m.name])),
    };
  }
}
