import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { csvExport, toCsv } from '../common/utils/csv';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { PrismaService } from '../prisma/prisma.service';
import {
  OrderActionDto,
  OrderQueryDto,
  UpdateOrderStatusDto,
} from './dto/order.dto';

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: OrderQueryDto) {
    const where = this.buildWhere(query);
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: this.include,
        orderBy: { [query.sortField || 'createdAt']: query.sortDirection },
        ...toSkipTake(query),
      }),
      this.prisma.order.count({ where }),
    ]);
    return collectionResponse(
      rows.map((row) => this.present(row)),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: this.include,
    });
    if (!order) throw new NotFoundException('Order not found.');
    return this.present(order);
  }

  async updateStatus(
    id: string,
    dto: UpdateOrderStatusDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const status = dto.status.toUpperCase();
    const order = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.update({
        where: { id },
        data: {
          status: status as any,
          fulfillmentStatus: status === 'DELIVERED' ? 'FULFILLED' : undefined,
          timeline: {
            create: {
              status,
              note: dto.note,
              actorId,
            },
          },
        },
        include: this.include,
      });
      await this.audit.write(
        {
          ...audit,
          action: status === 'DELIVERED' ? 'approve' : 'update',
          module: 'orders',
          targetId: id,
          targetLabel: updated.number,
          metadata: { status, note: dto.note },
        },
        tx,
      );
      return updated;
    });
    return this.present(order);
  }

  async cancel(
    id: string,
    dto: OrderActionDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    return this.updateStatus(
      id,
      { status: 'cancelled', note: dto.reason ?? 'Order cancelled.' },
      actorId,
      audit,
    );
  }

  async refund(
    id: string,
    dto: OrderActionDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const order = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.update({
        where: { id },
        data: {
          status: 'REFUNDED',
          paymentStatus: 'REFUNDED',
          timeline: {
            create: {
              status: 'REFUNDED',
              note: dto.reason ?? 'Order refunded.',
              actorId,
            },
          },
        },
        include: this.include,
      });
      await this.audit.write(
        {
          ...audit,
          action: 'approve',
          module: 'orders',
          targetId: id,
          targetLabel: updated.number,
          metadata: { paymentStatus: 'REFUNDED', reason: dto.reason },
        },
        tx,
      );
      return updated;
    });
    return this.present(order);
  }

  async export(query: OrderQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.order.findMany({
      where: this.buildWhere(query),
      include: this.include,
      take: 5000,
      orderBy: { createdAt: 'desc' },
    });
    await this.audit.write({ ...audit, action: 'export', module: 'orders' });
    return csvExport(
      `orders-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        rows.map((row) => this.present(row)),
        [
          { key: 'id', header: 'ID' },
          { key: 'number', header: 'Number' },
          { key: 'customerName', header: 'Customer' },
          { key: 'status', header: 'Status' },
          { key: 'paymentStatus', header: 'Payment Status' },
          { key: 'fulfillmentStatus', header: 'Fulfillment Status' },
          { key: 'grandTotal', header: 'Grand Total' },
          { key: 'createdAt', header: 'Created At' },
        ],
      ),
    );
  }

  private buildWhere(query: OrderQueryDto): Prisma.OrderWhereInput {
    const search = containsInsensitive(query.search);
    return {
      status: query.status?.toUpperCase() as any,
      paymentStatus: query.paymentStatus?.toUpperCase() as any,
      fulfillmentStatus: query.fulfillmentStatus?.toUpperCase() as any,
      OR: search
        ? [
            { number: search },
            { customer: { name: search } },
            { customer: { email: search } },
          ]
        : undefined,
    };
  }

  private present(order: any) {
    return {
      ...order,
      status: String(order.status).toLowerCase(),
      paymentStatus: String(order.paymentStatus).toLowerCase(),
      fulfillmentStatus: String(order.fulfillmentStatus).toLowerCase(),
      subtotal: Number(order.subtotal),
      discountTotal: Number(order.discountTotal),
      taxTotal: Number(order.taxTotal),
      shippingTotal: Number(order.shippingTotal),
      grandTotal: Number(order.grandTotal),
      customerName: order.customer?.name,
      items: order.items?.map((item: any) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
        totalPrice: Number(item.totalPrice),
      })),
    };
  }

  private readonly include = {
    customer: true,
    items: true,
    timeline: { orderBy: { createdAt: 'asc' as const } },
  };
}
