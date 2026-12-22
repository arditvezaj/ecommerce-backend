import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, ReturnStatus } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import type { MessageKey } from '../common/i18n/messages';
import { err, t } from '../common/i18n/translate';
import { StorageService } from '../common/storage/storage.service';
import { toNumber } from '../common/utils/number';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerNotifierService } from '../push/customer-notifier.service';
import { StaffNotifierService } from '../push/staff-notifier.service';
import { nextSequenceValue } from '../store/invoices/invoices.service';
import type {
  CreateReturnDto,
  RefundReturnDto,
  ReturnQueryDto,
} from './dto/order-operations.dto';
import { lockOrder, restockLines } from './order-effects';
import { mergeQuantities, RefundsService } from './refunds.service';

const INCLUDE = {
  items: {
    include: {
      orderItem: {
        select: { name: true, sku: true, productId: true, variantId: true },
      },
    },
  },
  order: {
    select: {
      id: true,
      number: true,
      grandTotal: true,
      guestName: true,
      guestEmail: true,
    },
  },
  customer: { select: { id: true, name: true, email: true, phone: true } },
  refunds: { select: { id: true, amount: true, status: true } },
} satisfies Prisma.ReturnRequestInclude;
type Loaded = Prisma.ReturnRequestGetPayload<{ include: typeof INCLUDE }>;

const DAY_MS = 86_400_000;
/** Statuses whose units are spoken for; rejected and cancelled ones are free again. */
const ACTIVE: ReturnStatus[] = [
  'REQUESTED',
  'APPROVED',
  'RECEIVED',
  'REFUNDED',
];

const presentItems = (row: Loaded) =>
  row.items.map((item) => ({
    orderItemId: item.orderItemId,
    productId: item.orderItem.productId,
    name: item.orderItem.name,
    sku: item.orderItem.sku,
    quantity: item.quantity,
  }));

const presentForStaff = (row: Loaded) => ({
  ...row,
  status: row.status.toLowerCase(),
  items: presentItems(row),
  order: { ...row.order, grandTotal: toNumber(row.order.grandTotal) },
  customerName: row.customer?.name ?? row.order.guestName ?? '',
  customerEmail: row.customer?.email ?? row.order.guestEmail ?? '',
  refunds: row.refunds.map((refund) => ({
    ...refund,
    amount: toNumber(refund.amount),
    status: refund.status.toLowerCase(),
  })),
});

const presentForCustomer = (row: Loaded) => ({
  id: row.id,
  number: row.number,
  orderId: row.orderId,
  orderNumber: row.order.number,
  status: row.status.toLowerCase(),
  statusLabel: t(`returnStatus.${row.status}` as MessageKey),
  reason: row.reason,
  comment: row.comment,
  photos: row.photos,
  staffNote: row.staffNote,
  items: presentItems(row),
  refundedAmount: row.refunds
    .filter((refund) => refund.status === 'SUCCEEDED')
    .reduce((sum, refund) => sum + toNumber(refund.amount), 0),
  canCancel: row.status === 'REQUESTED',
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

/**
 * Returns: the customer asks, staff approve or decline, receive the goods
 * (back into stock) and refund them.
 */
@Injectable()
export class ReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly refunds: RefundsService,
    private readonly notifier: CustomerNotifierService,
    private readonly staff: StaffNotifierService,
    private readonly storage: StorageService,
  ) {}

  // ------------------------------------------------------------- customers

  /** What can still be returned from an order, for the request form. */
  async eligibility(where: Prisma.OrderWhereInput) {
    const { order, open, until } = await this.returnable(this.prisma, where);
    return {
      canReturn: until !== null && [...open.values()].some((left) => left > 0),
      returnUntil: until,
      items: order.items.map((item) => ({
        orderItemId: item.id,
        name: item.name,
        returnableQuantity: until ? (open.get(item.id) ?? 0) : 0,
      })),
    };
  }

  async request(where: Prisma.OrderWhereInput, dto: CreateReturnDto) {
    const photos = this.storage.assertUploaded(dto.photos);
    const row = await this.prisma.$transaction(async (tx) => {
      const found = await tx.order.findFirst({ where, select: { id: true } });
      if (!found) throw new NotFoundException(err('order.notFound'));
      await lockOrder(tx, found.id);
      const { order, open, until } = await this.returnable(tx, where);
      if (!until) throw new ConflictException(err('return.notAllowed'));
      const items = mergeQuantities(dto.items);
      for (const { orderItemId, quantity } of items) {
        const item = order.items.find((line) => line.id === orderItemId);
        if (!item) throw new BadRequestException(err('order.itemNotFound'));
        const left = open.get(orderItemId) ?? 0;
        if (quantity > left) {
          throw new BadRequestException(
            err('return.tooMany', { name: item.name, count: left }),
          );
        }
      }
      const sequence = await nextSequenceValue(tx, 'return');
      const created = await tx.returnRequest.create({
        data: {
          number: `RET-${String(sequence).padStart(6, '0')}`,
          orderId: order.id,
          customerId: order.customerId,
          reason: dto.reason,
          comment: dto.comment?.trim() || null,
          photos,
          items: { create: items },
        },
        include: INCLUDE,
      });
      await this.timeline(tx, created, `Return ${created.number} requested.`);
      return created;
    });
    void this.staff.notify({
      text: {
        key: 'returnRequested',
        params: { number: row.number, order: row.order.number },
      },
      module: 'orders',
      targetId: row.orderId,
      audience: { module: 'orders', action: 'update' },
      data: { returnId: row.id },
    });
    return presentForCustomer(row);
  }

  async listFor(where: Prisma.ReturnRequestWhereInput) {
    const rows = await this.prisma.returnRequest.findMany({
      where,
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map(presentForCustomer);
  }

  async cancelFor(where: Prisma.ReturnRequestWhereInput) {
    const row = await this.prisma.returnRequest.findFirst({ where });
    if (!row) throw new NotFoundException(err('return.notFound'));
    return presentForCustomer(
      await this.move(row.id, ['REQUESTED'], { status: 'CANCELLED' }),
    );
  }

  // ----------------------------------------------------------------- staff

  async list(query: ReturnQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.ReturnRequestWhereInput = {
      status: query.status?.toUpperCase() as ReturnStatus | undefined,
      orderId: query.orderId,
      OR: search
        ? [
            { number: search },
            { order: { number: search } },
            { customer: { name: search } },
            { customer: { email: search } },
          ]
        : undefined,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.returnRequest.findMany({
        where,
        include: INCLUDE,
        orderBy: resolveOrderBy(query, {
          createdAt: 'createdAt',
          status: 'status',
          number: 'number',
        }),
        ...toSkipTake(query),
      }),
      this.prisma.returnRequest.count({ where }),
    ]);
    return collectionResponse(rows.map(presentForStaff), total, query);
  }

  async get(id: string) {
    const row = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: INCLUDE,
    });
    if (!row) throw new NotFoundException(err('return.notFound'));
    return presentForStaff(row);
  }

  async decide(
    id: string,
    approve: boolean,
    note: string | undefined,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const row = await this.move(
      id,
      ['REQUESTED'],
      {
        status: approve ? 'APPROVED' : 'REJECTED',
        staffNote: note?.trim() || null,
        decidedById: actorId,
        decidedAt: new Date(),
      },
      audit,
    );
    this.tell(row, approve ? 'returnApproved' : 'returnRejected');
    return presentForStaff(row);
  }

  async receive(
    id: string,
    restock: boolean,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const row = await this.move(
      id,
      ['APPROVED'],
      { status: 'RECEIVED', receivedAt: new Date() },
      audit,
      async (tx, current) => {
        if (!restock) return;
        const order = await tx.order.findUniqueOrThrow({
          where: { id: current.orderId },
          include: { items: true, timeline: true },
        });
        await restockLines(
          tx,
          order,
          current.items.flatMap((line) => {
            const item = order.items.find((i) => i.id === line.orderItemId);
            return item
              ? [
                  {
                    ...item,
                    quantity: Math.min(
                      line.quantity,
                      item.quantity - item.restockedQuantity,
                    ),
                  },
                ]
              : [];
          }),
          'customer-return',
          actorId,
        );
      },
    );
    this.tell(row, 'returnReceived');
    return presentForStaff(row);
  }

  /** Refunds the returned units (stock was handled when they were received). */
  async refund(
    id: string,
    dto: RefundReturnDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    // Claimed first, so a double click cannot refund twice.
    const row = await this.move(
      id,
      ['RECEIVED'],
      { status: 'REFUNDED' },
      audit,
    );
    try {
      await this.refunds.create(
        row.orderId,
        {
          items: row.items.map(({ orderItemId, quantity }) => ({
            orderItemId,
            quantity,
          })),
          amount: dto.amount,
          includeShipping: dto.includeShipping,
          restock: false,
          reason: `Return ${row.number}`,
        },
        { actorId, audit, returnRequestId: row.id },
      );
    } catch (error) {
      await this.prisma.returnRequest.update({
        where: { id },
        data: { status: 'RECEIVED' },
      });
      throw error;
    }
    return this.get(id);
  }

  // -------------------------------------------------------------- internals

  private async returnable(
    client: Prisma.TransactionClient,
    where: Prisma.OrderWhereInput,
  ) {
    const order = await client.order.findFirst({
      where,
      include: {
        items: true,
        returns: {
          where: { status: { in: ACTIVE } },
          include: { items: true },
        },
      },
    });
    if (!order) throw new NotFoundException(err('order.notFound'));
    const settings = await client.appSettings.findUnique({
      where: { singleton: true },
      select: { returnWindowDays: true },
    });
    const days = settings?.returnWindowDays ?? 14;
    const until =
      order.status === 'DELIVERED' && order.deliveredAt && days > 0
        ? new Date(order.deliveredAt.getTime() + days * DAY_MS)
        : null;
    const open = new Map(
      order.items.map((item) => {
        const claimed = order.returns
          .filter((row) => row.status !== 'REFUNDED')
          .flatMap((row) => row.items)
          .filter((line) => line.orderItemId === item.id)
          .reduce((sum, line) => sum + line.quantity, 0);
        // Refunded returns already count in refundedQuantity.
        return [
          item.id,
          Math.max(0, item.quantity - item.refundedQuantity - claimed),
        ];
      }),
    );
    return { order, open, until: until && until > new Date() ? until : null };
  }

  private move(
    id: string,
    from: ReturnStatus[],
    data: Prisma.ReturnRequestUpdateManyMutationInput & {
      status: ReturnStatus;
      decidedById?: string;
    },
    audit?: AuditLogInput,
    work?: (tx: Prisma.TransactionClient, row: Loaded) => Promise<void>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.returnRequest.updateMany({
        where: { id, status: { in: from } },
        data,
      });
      const row = await tx.returnRequest.findUnique({
        where: { id },
        include: INCLUDE,
      });
      if (!row) throw new NotFoundException(err('return.notFound'));
      if (!claimed.count) {
        throw new ConflictException(
          err('return.wrongStatus', {
            status: t(`returnStatus.${row.status}` as MessageKey),
          }),
        );
      }
      await work?.(tx, row);
      await this.timeline(
        tx,
        row,
        `Return ${row.number}: ${data.status.toLowerCase()}.`,
        audit?.actorId,
      );
      if (audit) {
        await this.audit.write(
          {
            ...audit,
            action: 'update',
            module: 'orders',
            targetId: row.orderId,
            targetLabel: row.number,
            metadata: { returnId: id, status: data.status },
          },
          tx,
        );
      }
      return row;
    });
  }

  private timeline(
    tx: Prisma.TransactionClient,
    row: Loaded,
    note: string,
    actorId?: string,
  ) {
    return tx.orderTimelineEvent.create({
      data: {
        orderId: row.orderId,
        status: `RETURN_${row.status}`,
        note,
        actorId,
        metadata: { returnId: row.id },
      },
    });
  }

  private tell(
    row: Loaded,
    key: 'returnApproved' | 'returnRejected' | 'returnReceived',
  ) {
    if (!row.customerId) return;
    void this.notifier
      .notify(row.customerId, {
        text: { key, params: { number: row.number } },
        module: 'returns',
        targetId: row.id,
        data: { returnId: row.id, orderId: row.orderId },
      })
      .catch(() => undefined);
  }
}
