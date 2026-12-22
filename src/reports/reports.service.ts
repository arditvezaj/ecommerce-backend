import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { err } from '../common/i18n/translate';
import { csvExport, toCsv, type CsvColumn } from '../common/utils/csv';
import { roundMoney, toNumber } from '../common/utils/number';
import { PrismaService } from '../prisma/prisma.service';
import type { ReportQueryDto } from './report.dto';

const DAY_MS = 86_400_000;
const MAX_DAYS = 731;

export interface Period {
  from: Date;
  /** Exclusive. */
  to: Date;
}

/** Paid orders created in the period; refunds are taken off separately. */
const PAID = Prisma.sql`o."paymentStatus" IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED') AND o."paidAt" IS NOT NULL`;
const inPeriod = ({ from, to }: Period) =>
  Prisma.sql`o."createdAt" >= ${from} AND o."createdAt" < ${to}`;
/** Units of a line the customer kept. */
const KEPT = Prisma.sql`(i."quantity" - i."refundedQuantity")`;
/** What was paid for the kept units, without tax. */
const NET = Prisma.sql`((i."totalPrice" - i."discountTotal") * ${KEPT} / NULLIF(i."quantity", 0))`;

const money = (value: unknown) => roundMoney(toNumber(value));

/** Whole days in UTC, like the dashboard: `to` is included. Default: last 30 days. */
export function reportPeriod(query: ReportQueryDto, now = new Date()): Period {
  const day = (value: string) =>
    new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  const last = day(query.to ?? now.toISOString());
  const from = query.from
    ? day(query.from)
    : new Date(last.getTime() - 29 * DAY_MS);
  const to = new Date(last.getTime() + DAY_MS);
  const days = (to.getTime() - from.getTime()) / DAY_MS;
  if (!(days >= 1 && days <= MAX_DAYS))
    throw new BadRequestException(err('report.invalidRange'));
  return { from, to };
}

/**
 * Figures for a period, by order date. Only paid orders count. Item-based
 * reports leave refunded units out; the sales report also subtracts refunds
 * by amount.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async sales(query: ReportQueryDto) {
    const period = reportPeriod(query);
    const unit = query.groupBy ?? 'day';
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT to_char(date_trunc(${unit}, o."createdAt"), 'YYYY-MM-DD') AS "period",
        COUNT(*)::int AS "orders",
        SUM(o."subtotal") AS "goods",
        SUM(o."discountTotal") AS "discounts",
        SUM(o."shippingTotal") AS "shipping",
        SUM(o."taxTotal") AS "tax",
        SUM(o."grandTotal") AS "gross",
        SUM(o."refundedTotal") AS "refunds"
      FROM "Order" o
      WHERE ${inPeriod(period)} AND ${PAID}
      GROUP BY 1 ORDER BY 1`;
    const data = rows.map((row) => ({
      period: String(row.period),
      orders: Number(row.orders),
      goods: money(row.goods),
      discounts: money(row.discounts),
      shipping: money(row.shipping),
      tax: money(row.tax),
      gross: money(row.gross),
      refunds: money(row.refunds),
      net: money(toNumber(row.gross) - toNumber(row.refunds)),
    }));
    const totals = sum(data, [
      'orders',
      'goods',
      'discounts',
      'shipping',
      'tax',
      'gross',
      'refunds',
      'net',
    ]);
    return this.result(period, data, {
      ...totals,
      averageOrder: totals.orders
        ? roundMoney(totals.gross / totals.orders)
        : 0,
    });
  }

  /** Revenue without tax minus cost, per product. Lines without a cost are counted apart. */
  async profit(query: ReportQueryDto) {
    const period = reportPeriod(query);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT i."productId" AS "productId",
        COALESCE(MAX(p."name"), MAX(i."name")) AS "name",
        COALESCE(MAX(p."sku"), MAX(i."sku")) AS "sku",
        SUM(${KEPT})::int AS "units",
        SUM(${NET}) AS "revenue",
        SUM(i."costPrice" * ${KEPT}) AS "cost",
        SUM(CASE WHEN i."costPrice" IS NULL THEN ${NET} ELSE 0 END) AS "withoutCost"
      FROM "OrderItem" i
      JOIN "Order" o ON o."id" = i."orderId"
      LEFT JOIN "Product" p ON p."id" = i."productId"
      WHERE ${inPeriod(period)} AND ${PAID} AND o."status" <> 'CANCELLED' AND ${KEPT} > 0
      GROUP BY i."productId", CASE WHEN i."productId" IS NULL THEN i."sku" END
      ORDER BY SUM(${NET}) - COALESCE(SUM(i."costPrice" * ${KEPT}), 0) DESC`;
    const data = rows.map((row) => {
      const revenue = money(row.revenue);
      const revenueWithoutCost = money(row.withoutCost);
      const cost = money(row.cost);
      const profit = roundMoney(revenue - revenueWithoutCost - cost);
      const known = revenue - revenueWithoutCost;
      return {
        productId: row.productId as string | null,
        name: String(row.name),
        sku: String(row.sku),
        units: Number(row.units),
        revenue,
        cost,
        profit,
        /** Percent of the revenue whose cost is known. */
        margin: known > 0 ? Math.round((profit / known) * 1000) / 10 : null,
        revenueWithoutCost,
      };
    });
    return this.result(
      period,
      data,
      sum(data, ['units', 'revenue', 'cost', 'profit', 'revenueWithoutCost']),
    );
  }

  /** Tax collected on goods per rate, after refunds of items. */
  async tax(query: ReportQueryDto) {
    const period = reportPeriod(query);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT i."taxRate" AS "rate",
        COUNT(DISTINCT o."id")::int AS "orders",
        SUM(${NET}) AS "taxable",
        SUM(${NET} * i."taxRate" / 100) AS "tax"
      FROM "OrderItem" i JOIN "Order" o ON o."id" = i."orderId"
      WHERE ${inPeriod(period)} AND ${PAID} AND o."status" <> 'CANCELLED' AND ${KEPT} > 0
      GROUP BY i."taxRate" ORDER BY i."taxRate"`;
    const data = rows.map((row) => ({
      rate: toNumber(row.rate),
      orders: Number(row.orders),
      taxable: money(row.taxable),
      tax: money(row.tax),
    }));
    return this.result(period, data, sum(data, ['taxable', 'tax']));
  }

  async coupons(query: ReportQueryDto) {
    const period = reportPeriod(query);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT o."couponCode" AS "code", MAX(c."name") AS "name",
        COUNT(*)::int AS "orders",
        SUM(o."discountTotal" - o."loyaltyDiscount") AS "discount",
        SUM(o."grandTotal" - o."refundedTotal") AS "revenue"
      FROM "Order" o LEFT JOIN "Coupon" c ON c."code" = o."couponCode"
      WHERE ${inPeriod(period)} AND ${PAID} AND o."status" <> 'CANCELLED'
        AND o."couponCode" IS NOT NULL
      GROUP BY o."couponCode" ORDER BY COUNT(*) DESC, o."couponCode"`;
    const data = rows.map((row) => ({
      code: String(row.code),
      name: (row.name as string | null) ?? '',
      orders: Number(row.orders),
      discount: money(row.discount),
      revenue: money(row.revenue),
    }));
    return this.result(
      period,
      data,
      sum(data, ['orders', 'discount', 'revenue']),
    );
  }

  /** What the stock is worth right now, per warehouse, at cost and at selling price. */
  async inventory() {
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT w."id" AS "warehouseId", w."name" AS "warehouse",
        COUNT(*) FILTER (WHERE s."quantity" > 0)::int AS "items",
        COALESCE(SUM(s."quantity"), 0)::int AS "units",
        COALESCE(SUM(s."quantity" * p."costPrice"), 0) AS "cost",
        COALESCE(SUM(s."quantity" * COALESCE(v."price", p."discountPrice", p."basePrice")), 0) AS "retail",
        COALESCE(SUM(s."quantity") FILTER (WHERE p."costPrice" IS NULL), 0)::int AS "unitsWithoutCost"
      FROM "InventoryItem" s
      JOIN "Warehouse" w ON w."id" = s."warehouseId"
      LEFT JOIN "ProductVariant" v ON v."id" = s."variantId"
      JOIN "Product" p ON p."id" = COALESCE(s."productId", v."productId")
      GROUP BY w."id", w."name" ORDER BY w."name"`;
    const data = rows.map((row) => ({
      warehouseId: String(row.warehouseId),
      warehouse: String(row.warehouse),
      items: Number(row.items),
      units: Number(row.units),
      costValue: money(row.cost),
      retailValue: money(row.retail),
      unitsWithoutCost: Number(row.unitsWithoutCost),
    }));
    return {
      asOf: new Date(),
      data,
      totals: sum(data, [
        'items',
        'units',
        'costValue',
        'retailValue',
        'unitsWithoutCost',
      ]),
    };
  }

  /** Any report as a CSV file, in the shape of the other exports. */
  async export(name: string, query: ReportQueryDto) {
    const { data } = await this.run(name, query);
    const rows = data as Array<Record<string, unknown>>;
    const columns: CsvColumn<Record<string, unknown>>[] = Object.keys(
      rows[0] ?? {},
    )
      .filter((key) => !key.endsWith('Id'))
      .map((key) => ({
        key,
        header: key
          .replace(/([A-Z])/g, ' $1')
          .replace(/^./, (letter) => letter.toUpperCase()),
      }));
    return csvExport(
      `report-${name}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(rows, columns),
    );
  }

  private run(name: string, query: ReportQueryDto) {
    switch (name) {
      case 'sales':
        return this.sales(query);
      case 'profit':
        return this.profit(query);
      case 'tax':
        return this.tax(query);
      case 'coupons':
        return this.coupons(query);
      default:
        return this.inventory();
    }
  }

  private result<T, U>({ from, to }: Period, data: T[], totals: U) {
    return {
      from: from.toISOString().slice(0, 10),
      to: new Date(to.getTime() - DAY_MS).toISOString().slice(0, 10),
      data,
      totals,
    };
  }
}

const sum = <K extends string>(
  rows: Array<Record<K, number>>,
  keys: readonly K[],
) =>
  Object.fromEntries(
    keys.map((key) => [
      key,
      roundMoney(rows.reduce((total, row) => total + row[key], 0)),
    ]),
  ) as Record<K, number>;
