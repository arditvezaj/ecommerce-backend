import { toNumber } from '../../common/utils/number';
import { INVOICE_COPY, type InvoiceCopy } from './invoice-i18n';
import {
  INTL_LOCALE,
  resolveLocale,
  type StoreLocale,
} from '../../common/i18n/locale';

/** Seller details frozen on the invoice when it is issued. */
export interface SellerSnapshot {
  name: string;
  address?: string | null;
  taxNumber?: string | null;
  email?: string | null;
  logoUrl?: string | null;
  timezone?: string | null;
}

export interface BuyerSnapshot {
  name: string;
  email?: string | null;
}

export interface InvoiceRecord {
  number: string;
  issuedAt: Date;
  locale: string;
  currency: string;
  seller: unknown;
  buyer: unknown;
}

/** The stored order, as loaded from the database (Decimals allowed). */
export interface InvoiceOrder {
  number: string;
  createdAt: Date;
  status: string;
  paymentStatus: string;
  subtotal: unknown;
  discountTotal: unknown;
  taxTotal: unknown;
  shippingTotal: unknown;
  grandTotal: unknown;
  couponCode?: string | null;
  customerNote?: string | null;
  shippingAddress: unknown;
  items: Array<{
    name: string;
    sku: string;
    quantity: number;
    unitPrice: unknown;
    totalPrice: unknown;
  }>;
}

export interface InvoiceTotalRow {
  key: 'subtotal' | 'discount' | 'shipping' | 'tax' | 'total';
  label: string;
  /** Exactly the stored order amount (discount is shown negative). */
  amount: number;
  value: string;
  strong?: boolean;
}

/** Everything the PDF and the email render, already translated and formatted. */
export interface InvoiceDocument {
  locale: StoreLocale;
  copy: InvoiceCopy;
  title: string;
  number: string;
  seller: {
    name: string;
    lines: string[];
    email: string | null;
    logoUrl: string | null;
  };
  meta: Array<{ label: string; value: string }>;
  billTo: { heading: string; lines: string[] };
  shipTo: { heading: string; lines: string[] };
  columns: {
    item: string;
    sku: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
  };
  lines: Array<{
    name: string;
    sku: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
  }>;
  totals: InvoiceTotalRow[];
  payment: Array<{ label: string; value: string }>;
  note: { label: string; text: string } | null;
  /** Set for cancelled/refunded orders: the invoice stays downloadable but marked. */
  statusMark: { mark: string; notice: string } | null;
  /** PDF metadata date: the issue date, so regenerated files are identical. */
  issuedAt: Date;
}

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : '';

/** Currency formatter for the invoice language (same Intl rules the app uses). */
export function moneyFormatter(locale: StoreLocale, currency: string) {
  let format: Intl.NumberFormat;
  try {
    format = new Intl.NumberFormat(INTL_LOCALE[locale], {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  } catch {
    // Unknown currency code: plain number followed by the code.
    const plain = new Intl.NumberFormat(INTL_LOCALE[locale], {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return (amount: number) => `${plain.format(amount)} ${currency}`;
  }
  return (amount: number) => format.format(amount);
}

export function dateFormatter(locale: StoreLocale, timeZone?: string | null) {
  const make = (zone?: string) =>
    new Intl.DateTimeFormat(INTL_LOCALE[locale], {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: zone,
    });
  let format: Intl.DateTimeFormat;
  try {
    format = make(timeZone || 'UTC');
  } catch {
    format = make('UTC');
  }
  return (date: Date) => format.format(date);
}

export const addressLines = (address: unknown): string[] => {
  const a = asObject(address);
  const cityLine = [text(a.postalCode), text(a.city)].filter(Boolean).join(' ');
  return [
    text(a.name),
    text(a.line1),
    text(a.line2),
    cityLine,
    text(a.region),
    text(a.country),
    text(a.phone),
  ].filter(Boolean);
};

/**
 * Builds the invoice from the stored order and the invoice record. Amounts
 * are taken from the order as stored: nothing is recomputed here, so the
 * invoice always matches what the customer was charged.
 */
export function buildInvoiceDocument(input: {
  invoice: InvoiceRecord;
  order: InvoiceOrder;
  paymentMethodName?: string | null;
  shippingMethodName?: string | null;
}): InvoiceDocument {
  const { invoice, order } = input;
  const locale = resolveLocale(invoice.locale);
  const copy = INVOICE_COPY[locale];
  const seller = asObject(invoice.seller) as unknown as SellerSnapshot;
  const buyer = asObject(invoice.buyer) as unknown as BuyerSnapshot;
  const money = moneyFormatter(locale, invoice.currency);
  const date = dateFormatter(locale, seller.timezone);

  const subtotal = toNumber(order.subtotal);
  const discount = toNumber(order.discountTotal);
  const shipping = toNumber(order.shippingTotal);
  const tax = toNumber(order.taxTotal);
  const total = toNumber(order.grandTotal);

  const totals: InvoiceTotalRow[] = [
    {
      key: 'subtotal',
      label: copy.subtotal,
      amount: subtotal,
      value: money(subtotal),
    },
  ];
  if (discount > 0) {
    totals.push({
      key: 'discount',
      label: order.couponCode
        ? copy.discountWithCode(order.couponCode)
        : copy.discount,
      amount: -discount,
      value: money(-discount),
    });
  }
  totals.push(
    {
      key: 'shipping',
      label: copy.shipping,
      amount: shipping,
      value: shipping === 0 ? copy.free : money(shipping),
    },
    { key: 'tax', label: copy.tax, amount: tax, value: money(tax) },
    {
      key: 'total',
      label: copy.grandTotal,
      amount: total,
      value: money(total),
      strong: true,
    },
  );

  const sellerLines = [
    ...text(seller.address)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
    seller.taxNumber ? `${copy.taxNumber}: ${seller.taxNumber}` : '',
    text(seller.email),
  ].filter(Boolean);

  const status = String(order.status).toUpperCase();
  const paymentStatus = String(order.paymentStatus).toUpperCase();
  const statusMark =
    status === 'CANCELLED'
      ? { mark: copy.cancelledMark, notice: copy.cancelledNotice }
      : status === 'REFUNDED' || paymentStatus === 'REFUNDED'
        ? { mark: copy.refundedMark, notice: copy.refundedNotice }
        : null;

  const payment = [
    input.paymentMethodName
      ? { label: copy.paymentMethod, value: input.paymentMethodName }
      : null,
    {
      label: copy.paymentStatus,
      value: copy.paymentStatuses[paymentStatus] ?? paymentStatus,
    },
    input.shippingMethodName
      ? { label: copy.shippingMethod, value: input.shippingMethodName }
      : null,
  ].filter((row): row is { label: string; value: string } => row !== null);

  return {
    locale,
    copy,
    title: copy.invoice,
    number: invoice.number,
    seller: {
      name: text(seller.name),
      lines: sellerLines,
      email: text(seller.email) || null,
      logoUrl: text(seller.logoUrl) || null,
    },
    meta: [
      { label: copy.invoiceNumber, value: invoice.number },
      { label: copy.invoiceDate, value: date(invoice.issuedAt) },
      { label: copy.orderNumber, value: order.number },
      { label: copy.orderDate, value: date(order.createdAt) },
    ],
    billTo: {
      heading: copy.billTo,
      lines: [text(buyer.name), text(buyer.email)].filter(Boolean),
    },
    shipTo: {
      heading: copy.shipTo,
      lines: addressLines(order.shippingAddress),
    },
    columns: {
      item: copy.item,
      sku: copy.sku,
      quantity: copy.quantity,
      unitPrice: copy.unitPrice,
      lineTotal: copy.lineTotal,
    },
    lines: order.items.map((item) => ({
      name: item.name,
      sku: item.sku,
      quantity: String(item.quantity),
      unitPrice: money(toNumber(item.unitPrice)),
      lineTotal: money(toNumber(item.totalPrice)),
    })),
    totals,
    payment,
    note: text(order.customerNote)
      ? { label: copy.note, text: text(order.customerNote) }
      : null,
    statusMark,
    issuedAt: invoice.issuedAt,
  };
}
