import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { bestEffort } from '../../common/utils/best-effort';
import { collectionResponse, toSkipTake } from '../../common/utils/pagination';
import { resolveOrderBy } from '../../common/utils/sort';
import { applyStockDelta } from '../../inventory/stock-ledger';
import { hasReservedStock } from '../../orders/order-stock';
import { PrismaService } from '../../prisma/prisma.service';
import { CustomerNotifierService } from '../../push/customer-notifier.service';
import {
  presentStoreOrder,
  STORE_ORDER_INCLUDE,
} from '../common/store-presenters';
import { StoreSettingsService } from '../common/store-settings.service';
import { StoreOrderQueryDto } from './dto/store-order.dto';
import { err } from '../../common/i18n/translate';

/** Orders a customer may still cancel themselves (mirrors canCustomerCancel). */
const CANCELLABLE: Prisma.OrderWhereInput = {
  OR: [
    { status: 'PENDING' },
    { status: 'PROCESSING', paymentStatus: { not: 'PAID' } },
  ],
};

@Injectable()
export class StoreOrdersService {
  private readonly logger = new Logger(StoreOrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly notifier: CustomerNotifierService,
    private readonly store: StoreSettingsService,
  ) {}

  async list(customerId: string, query: StoreOrderQueryDto) {
    const where: Prisma.OrderWhereInput = {
      customerId,
      status: query.status
        ? (query.status.toUpperCase() as OrderStatus)
        : undefined,
    };
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: STORE_ORDER_INCLUDE,
        orderBy: resolveOrderBy(query, {
          createdAt: 'createdAt',
          total: 'grandTotal',
          status: 'status',
        }),
        ...toSkipTake(query),
      }),
      this.prisma.order.count({ where }),
    ]);
    const methods = await this.store.methodNames(rows);
    return collectionResponse(
      rows.map((row) => presentStoreOrder(row, methods)),
      totalItems,
      query,
    );
  }

  async get(customerId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: STORE_ORDER_INCLUDE,
    });
    // Other customers' orders are indistinguishable from missing ones.
    if (!order) throw new NotFoundException(err('order.notFound'));
    return presentStoreOrder(order, await this.store.methodNames([order]));
  }

  async cancel(
    customerId: string,
    orderId: string,
    reason: string | undefined,
    context: { requestId?: string; ip?: string } = {},
  ) {
    const order = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.order.findFirst({
        where: { id: orderId, customerId },
        include: { items: true, timeline: true },
      });
      if (!existing) throw new NotFoundException(err('order.notFound'));

      // Conditional update: a concurrent admin status change wins cleanly.
      const claimed = await tx.order.updateMany({
        where: { id: orderId, customerId, ...CANCELLABLE },
        data: { status: 'CANCELLED' },
      });
      if (claimed.count === 0) {
        throw new ConflictException(err('order.cannotCancel'));
      }

      // Manual or seeded orders never took stock or a coupon use.
      const reserved = hasReservedStock(existing);
      for (const item of reserved ? existing.items : []) {
        if (!item.productId) continue;
        await applyStockDelta(tx, {
          productId: item.productId,
          variantId: item.variantId,
          delta: item.quantity,
          type: 'RETURN',
          reason: 'order-cancelled',
          note: existing.number,
        });
      }
      if (reserved && existing.couponCode) {
        await tx.coupon.updateMany({
          where: { code: existing.couponCode, usageCount: { gt: 0 } },
          data: { usageCount: { decrement: 1 } },
        });
      }
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status: 'CANCELLED',
          note: reason?.trim() || 'Cancelled by the customer.',
          metadata: { source: 'store', customerId },
        },
      });
      return tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: STORE_ORDER_INCLUDE,
      });
    });

    await bestEffort(this.logger, `Audit of cancelled ${order.number}`, () =>
      this.audit.write({
        action: 'update',
        module: 'orders',
        targetId: order.id,
        targetLabel: order.number,
        metadata: { source: 'store', customerId, status: 'CANCELLED', reason },
        requestId: context.requestId,
        ip: context.ip,
      }),
    );
    await bestEffort(this.logger, `Notification for ${order.number}`, () =>
      this.notifier.notify(customerId, {
        text: { key: 'orderCancelled', params: { number: order.number } },
        module: 'orders',
        targetId: order.id,
      }),
    );
    return presentStoreOrder(order, await this.store.methodNames([order]));
  }
}
