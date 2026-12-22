import { randomUUID } from 'crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CustomerStatus, Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { csvExport, toCsv } from '../common/utils/csv';
import { roundMoney, toNumber } from '../common/utils/number';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { addPoints } from '../loyalty/loyalty-ledger';
import { ORDER_INCLUDE, presentOrder } from '../orders/order.presenter';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdjustPointsDto,
  CustomerQueryDto,
  UpdateCustomerDto,
  UpdateCustomerStatusDto,
} from './dto/customer.dto';
import { err } from '../common/i18n/translate';

const SORT_FIELDS = {
  name: 'name',
  email: 'email',
  status: 'status',
  accountStatus: 'status',
  lastLoginAt: 'lastLoginAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  orderCount: (direction: 'asc' | 'desc') => ({
    orders: { _count: direction },
  }),
};

/** Never select the password hash for admin responses. */
const CUSTOMER_SELECT = {
  id: true,
  email: true,
  name: true,
  phone: true,
  avatarUrl: true,
  loyaltyPoints: true,
  emailVerifiedAt: true,
  marketingOptInAt: true,
  status: true,
  lastLoginAt: true,
  passwordHash: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { orders: true } },
} satisfies Prisma.CustomerSelect;

type CustomerRow = Prisma.CustomerGetPayload<{
  select: typeof CUSTOMER_SELECT;
}>;

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  async list(query: CustomerQueryDto) {
    const where = this.where(query);
    const [rows, totalItems] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        select: CUSTOMER_SELECT,
        orderBy: resolveOrderBy(query, SORT_FIELDS),
        ...toSkipTake(query),
      }),
      this.prisma.customer.count({ where }),
    ]);
    const spent = await this.totalSpent(rows.map((row) => row.id));
    return collectionResponse(
      rows.map((row) => this.present(row, spent.get(row.id) ?? 0)),
      totalItems,
      query,
    );
  }

  async get(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      select: {
        ...CUSTOMER_SELECT,
        addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] },
        orders: {
          include: ORDER_INCLUDE,
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });
    if (!customer) throw new NotFoundException(err('customer.notFound'));
    const { addresses, orders, ...row } = customer;
    const spent = await this.totalSpent([id]);
    return {
      ...this.present(row, spent.get(id) ?? 0),
      addresses,
      recentOrders: orders.map(presentOrder),
      stats: {
        orderCount: row._count.orders,
        totalSpent: spent.get(id) ?? 0,
        lastOrderAt: orders[0]?.createdAt ?? null,
      },
    };
  }

  async update(id: string, dto: UpdateCustomerDto, audit: AuditLogInput) {
    await this.ensureExists(id);
    const customer = await this.prisma.customer.update({
      where: { id },
      data: { name: dto.name?.trim(), phone: dto.phone },
      select: CUSTOMER_SELECT,
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'customers',
      targetId: id,
      targetLabel: customer.email,
    });
    return this.present(customer);
  }

  async updateStatus(
    id: string,
    dto: UpdateCustomerStatusDto,
    audit: AuditLogInput,
  ) {
    await this.ensureExists(id);
    const status = dto.status.toUpperCase() as CustomerStatus;
    const customer = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.customer.update({
        where: { id },
        data: { status },
        select: CUSTOMER_SELECT,
      });
      if (status !== 'ACTIVE') {
        // Signs the customer out of the mobile app on every device.
        await tx.customerRefreshToken.updateMany({
          where: { customerId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await this.audit.write(
        {
          ...audit,
          action: 'update',
          module: 'customers',
          targetId: id,
          targetLabel: updated.email,
          metadata: { status: status.toLowerCase() },
        },
        tx,
      );
      return updated;
    });
    return this.present(customer);
  }

  async points(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      select: {
        loyaltyPoints: true,
        loyaltyEntries: { orderBy: { createdAt: 'desc' }, take: 100 },
      },
    });
    if (!customer) throw new NotFoundException(err('customer.notFound'));
    return {
      points: customer.loyaltyPoints,
      history: customer.loyaltyEntries,
    };
  }

  async adjustPoints(id: string, dto: AdjustPointsDto, audit: AuditLogInput) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const customer = await tx.customer.findUnique({ where: { id } });
      if (!customer) throw new NotFoundException(err('customer.notFound'));
      if (customer.loyaltyPoints + dto.points < 0) {
        throw new BadRequestException(
          err('loyalty.notEnough', { points: customer.loyaltyPoints }),
        );
      }
      await addPoints(tx, {
        customerId: id,
        type: 'adjust',
        points: dto.points,
        note: dto.note.trim(),
        key: `adjust:${randomUUID()}`,
      });
      await this.audit.write(
        {
          ...audit,
          action: 'update',
          module: 'customers',
          targetId: id,
          targetLabel: customer.email,
          metadata: { points: dto.points, note: dto.note },
        },
        tx,
      );
    });
    return this.points(id);
  }

  async export(query: CustomerQueryDto, audit: AuditLogInput) {
    const rows = await this.prisma.customer.findMany({
      where: this.where(query),
      select: CUSTOMER_SELECT,
      orderBy: resolveOrderBy(query, SORT_FIELDS),
      take: 5000,
    });
    const spent = await this.totalSpent(rows.map((row) => row.id));
    await this.audit.write({ ...audit, action: 'export', module: 'customers' });
    return csvExport(
      `customers-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        rows.map((row) => this.present(row, spent.get(row.id) ?? 0)),
        [
          { key: 'id', header: 'ID' },
          { key: 'name', header: 'Name' },
          { key: 'email', header: 'Email' },
          { key: 'phone', header: 'Phone' },
          { key: 'status', header: 'Status' },
          { key: 'orderCount', header: 'Orders' },
          { key: 'totalSpent', header: 'Total Spent' },
          { key: 'createdAt', header: 'Created At' },
        ],
      ),
    );
  }

  private async ensureExists(id: string) {
    const exists = await this.prisma.customer.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!exists) throw new NotFoundException(err('customer.notFound'));
  }

  /** Sum of paid order totals, less refunds, per customer. */
  private async totalSpent(ids: string[]) {
    if (!ids.length) return new Map<string, number>();
    const rows = await this.prisma.order.groupBy({
      by: ['customerId'],
      where: {
        customerId: { in: ids },
        paymentStatus: { in: ['PAID', 'PARTIALLY_REFUNDED'] },
      },
      _sum: { grandTotal: true, refundedTotal: true },
    });
    return new Map(
      rows.map((row) => [
        row.customerId as string,
        roundMoney(
          toNumber(row._sum.grandTotal) - toNumber(row._sum.refundedTotal),
        ),
      ]),
    );
  }

  private where(query: CustomerQueryDto): Prisma.CustomerWhereInput {
    const search = containsInsensitive(query.search);
    return {
      status: query.status
        ? (query.status.toUpperCase() as CustomerStatus)
        : undefined,
      OR: search
        ? [{ name: search }, { email: search }, { phone: search }]
        : undefined,
    };
  }

  private present(customer: CustomerRow, totalSpent = 0) {
    const { passwordHash, _count, ...safe } = customer;
    const status = String(customer.status).toLowerCase();
    return {
      ...safe,
      status,
      accountStatus: status,
      /** False for guest customers created from orders without an app account. */
      registered: Boolean(passwordHash),
      orderCount: _count.orders,
      totalSpent,
    };
  }
}
