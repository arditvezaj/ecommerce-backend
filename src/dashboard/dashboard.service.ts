import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async metrics(range: '7d' | '30d' | '90d' = '30d') {
    const days = Number(range.replace('d', ''));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const [orders, products, users, lowStock, revenue, recentOrders] =
      await this.prisma.$transaction([
        this.prisma.order.count({ where: { createdAt: { gte: since } } }),
        this.prisma.product.count(),
        this.prisma.user.count(),
        this.prisma.product.count({ where: { stock: { lte: 5 } } }),
        this.prisma.order.aggregate({
          where: { createdAt: { gte: since }, paymentStatus: 'PAID' },
          _sum: { grandTotal: true },
        }),
        this.prisma.order.findMany({
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: { customer: true },
        }),
      ]);

    return {
      range,
      totals: {
        orders,
        products,
        users,
        lowStock,
        revenue: Number(revenue._sum.grandTotal ?? 0),
      },
      recentOrders: recentOrders.map((order) => ({
        id: order.id,
        number: order.number,
        customerName: order.customer?.name,
        status: order.status.toLowerCase(),
        grandTotal: Number(order.grandTotal),
        createdAt: order.createdAt,
      })),
    };
  }
}
