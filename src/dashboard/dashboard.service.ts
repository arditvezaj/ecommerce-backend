import { Injectable } from '@nestjs/common';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuthenticatedUser, PermissionMap } from '../common/types';
import { roundMoney, toNumber } from '../common/utils/number';
import { PrismaService } from '../prisma/prisma.service';

export type DashboardRange = '7d' | '30d' | '90d';

const DAY_MS = 24 * 60 * 60 * 1000;
const EXCLUDED_FROM_SALES = ['CANCELLED', 'REFUNDED'] as const;

const can = (
  permissions: PermissionMap | undefined,
  module: keyof PermissionMap,
  action: 'view' | 'update' | 'approve',
) => Boolean(permissions?.[module]?.manage || permissions?.[module]?.[action]);

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async metrics(range: DashboardRange = '30d', user?: AuthenticatedUser) {
    const days = Number(range.replace('d', ''));
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const since = new Date(todayStart.getTime() - (days - 1) * DAY_MS);
    const inRange = { createdAt: { gte: since } };

    const [
      totalOrders,
      totalProducts,
      totalUsers,
      totalCustomers,
      lowStockProducts,
      pendingOrders,
      pendingReviews,
      revenue,
      rangeOrders,
      bestSellers,
      recentOrders,
      recentActivity,
    ] = await Promise.all([
      this.prisma.order.count({ where: inRange }),
      this.prisma.product.count(),
      this.prisma.user.count(),
      this.prisma.customer.count(),
      this.prisma.product.count({
        where: {
          trackInventory: true,
          stock: { lte: this.prisma.product.fields.lowStockThreshold },
        },
      }),
      this.prisma.order.count({ where: { status: 'PENDING' } }),
      this.prisma.review.count({ where: { status: 'PENDING' } }),
      this.prisma.order.aggregate({
        where: {
          ...inRange,
          paymentStatus: { in: ['PAID', 'PARTIALLY_REFUNDED'] },
        },
        _sum: { grandTotal: true, refundedTotal: true },
      }),
      this.prisma.order.findMany({
        where: inRange,
        select: {
          createdAt: true,
          grandTotal: true,
          refundedTotal: true,
          paymentStatus: true,
          status: true,
        },
      }),
      this.prisma.orderItem.groupBy({
        by: ['productId'],
        where: {
          productId: { not: null },
          order: { ...inRange, status: { notIn: [...EXCLUDED_FROM_SALES] } },
        },
        _sum: { quantity: true, totalPrice: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 5,
      }),
      this.prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { customer: { select: { name: true } } },
      }),
      this.audit.latest(10),
    ]);

    const totalRevenue = roundMoney(
      toNumber(revenue._sum.grandTotal) - toNumber(revenue._sum.refundedTotal),
    );
    const bestSellingProducts = await this.nameBestSellers(bestSellers);

    return {
      range,
      totalRevenue,
      totalOrders,
      totalCustomers,
      lowStockProducts,
      pendingOrders,
      salesByDay: this.salesByDay(rangeOrders, since, days),
      bestSellingProducts,
      recentActivity,
      roleWidgets: this.roleWidgets(user?.permissions, {
        pendingOrders,
        lowStockProducts,
        pendingReviews,
        totalCustomers,
        totalRevenue,
      }),
      // Legacy shape kept for existing API consumers.
      totals: {
        orders: totalOrders,
        products: totalProducts,
        users: totalUsers,
        lowStock: lowStockProducts,
        revenue: totalRevenue,
      },
      recentOrders: recentOrders.map((order) => ({
        id: order.id,
        number: order.number,
        orderNumber: order.number,
        customerName: order.customer?.name,
        status: order.status.toLowerCase(),
        grandTotal: toNumber(order.grandTotal),
        total: toNumber(order.grandTotal),
        createdAt: order.createdAt,
      })),
    };
  }

  /** One bucket per UTC day in the range, zero-filled. Revenue counts paid orders, less refunds. */
  private salesByDay(
    orders: Array<{
      createdAt: Date;
      grandTotal: unknown;
      refundedTotal: unknown;
      paymentStatus: string;
      status: string;
    }>,
    since: Date,
    days: number,
  ) {
    const buckets = new Map<string, { revenue: number; orders: number }>();
    for (let index = 0; index < days; index += 1) {
      const label = new Date(since.getTime() + index * DAY_MS)
        .toISOString()
        .slice(0, 10);
      buckets.set(label, { revenue: 0, orders: 0 });
    }
    for (const order of orders) {
      const bucket = buckets.get(order.createdAt.toISOString().slice(0, 10));
      if (!bucket) continue;
      bucket.orders += 1;
      if (['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)) {
        bucket.revenue +=
          toNumber(order.grandTotal) - toNumber(order.refundedTotal);
      }
    }
    return [...buckets.entries()].map(([label, value]) => ({
      label,
      revenue: roundMoney(value.revenue),
      orders: value.orders,
    }));
  }

  private async nameBestSellers(
    rows: Array<{
      productId: string | null;
      _sum: { quantity: number | null; totalPrice: unknown };
    }>,
  ) {
    const ids = rows.map((row) => row.productId).filter(Boolean) as string[];
    const products = ids.length
      ? await this.prisma.product.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true },
        })
      : [];
    const names = new Map(
      products.map((product) => [product.id, product.name]),
    );
    return rows.map((row) => ({
      productId: row.productId ?? '',
      name: names.get(row.productId ?? '') ?? 'Deleted product',
      units: row._sum.quantity ?? 0,
      revenue: roundMoney(toNumber(row._sum.totalPrice)),
    }));
  }

  private roleWidgets(
    permissions: PermissionMap | undefined,
    stats: {
      pendingOrders: number;
      lowStockProducts: number;
      pendingReviews: number;
      totalCustomers: number;
      totalRevenue: number;
    },
  ) {
    const widgets: Array<{
      title: string;
      value: string;
      description: string;
    }> = [];
    if (can(permissions, 'orders', 'update')) {
      widgets.push({
        title: 'Orders to process',
        value: String(stats.pendingOrders),
        description: 'Pending orders waiting for fulfillment.',
      });
    }
    if (can(permissions, 'inventory', 'update')) {
      widgets.push({
        title: 'Low stock',
        value: String(stats.lowStockProducts),
        description: 'Products at or below their low-stock threshold.',
      });
    }
    if (can(permissions, 'reviews', 'approve')) {
      widgets.push({
        title: 'Reviews to moderate',
        value: String(stats.pendingReviews),
        description: 'Customer reviews awaiting approval.',
      });
    }
    if (can(permissions, 'users', 'view')) {
      widgets.push({
        title: 'Customers',
        value: String(stats.totalCustomers),
        description: 'Registered storefront customers.',
      });
    }
    if (can(permissions, 'orders', 'view')) {
      widgets.push({
        title: 'Revenue',
        value: stats.totalRevenue.toFixed(2),
        description: 'Paid order revenue in the selected range.',
      });
    }
    return widgets;
  }
}
