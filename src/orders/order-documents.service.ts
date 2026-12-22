import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import PDFDocument from 'pdfkit';
import {
  INTL_LOCALE,
  resolveLocale,
  type StoreLocale,
} from '../common/i18n/locale';
import { err, t } from '../common/i18n/translate';
import { toNumber } from '../common/utils/number';
import { PrismaService } from '../prisma/prisma.service';
import { presentAddress } from './order.presenter';
import type { RefundItem } from './refunds.service';

interface Sheet {
  title: string;
  number: string;
  date: Date;
  seller: string[];
  meta: Array<[string, string]>;
  blocks: Array<[string, string[]]>;
  columns: [string, string, string, string?];
  rows: Array<[string, string, string, string?]>;
  total?: [string, string];
  notes: string[];
}

const addressLines = (value: unknown) => {
  const a = presentAddress(value);
  return [
    a.name,
    a.line1,
    a.line2,
    [a.postalCode, a.city].filter(Boolean).join(' '),
    a.region,
    a.country,
    a.phone,
  ].filter(Boolean);
};

/** Credit notes and packing slips as PDFs, in the same font as invoices. */
@Injectable()
export class OrderDocumentsService {
  constructor(private readonly prisma: PrismaService) {}

  /** For customers: `rejects` other people's orders through `where`. */
  async creditNote(refundId: string, where: Prisma.OrderWhereInput = {}) {
    const refund = await this.prisma.refund.findFirst({
      where: { id: refundId, status: 'SUCCEEDED', order: where },
      include: {
        order: {
          include: {
            invoice: true,
            customer: { select: { name: true, email: true } },
          },
        },
      },
    });
    if (!refund) throw new NotFoundException(err('refund.notFound'));
    const { order } = refund;
    const { locale, currency, seller } = await this.context(
      order.locale,
      order.invoice?.locale,
    );
    const money = (value: unknown) =>
      new Intl.NumberFormat(INTL_LOCALE[locale], {
        style: 'currency',
        currency: order.invoice?.currency ?? currency,
      }).format(toNumber(value));
    const items = refund.items as unknown as RefundItem[];
    const listed = items.reduce((sum, item) => sum + item.amount, 0);
    const other = toNumber(refund.amount) - listed;
    const say = (key: Parameters<typeof t>[0]) => t(key, {}, locale);
    const pdf = await renderSheet(
      {
        title: say('doc.creditNote'),
        number: refund.creditNoteNumber ?? '',
        date: refund.completedAt ?? refund.createdAt,
        seller,
        meta: [
          [say('doc.order'), order.number],
          ...(order.invoice
            ? ([[say('doc.invoice'), order.invoice.number]] as Array<
                [string, string]
              >)
            : []),
          [
            say('doc.date'),
            this.date(refund.completedAt ?? refund.createdAt, locale),
          ],
        ],
        blocks: [
          [
            say('doc.customer'),
            [
              order.customer?.name ?? order.guestName ?? '',
              order.customer?.email ?? order.guestEmail ?? '',
            ].filter(Boolean),
          ],
        ],
        columns: [
          say('doc.item'),
          'SKU',
          say('doc.quantity'),
          say('doc.amount'),
        ],
        rows: [
          ...items.map((item): Sheet['rows'][number] => [
            item.name,
            item.sku,
            String(item.quantity),
            money(item.amount),
          ]),
          ...(Math.abs(other) >= 0.01
            ? ([
                [say('doc.otherRefund'), '', '', money(other)],
              ] as Sheet['rows'])
            : []),
        ],
        total: [say('doc.totalRefunded'), money(refund.amount)],
        notes: [
          ...(refund.reason ? [`${say('doc.reason')}: ${refund.reason}`] : []),
          say('doc.taxIncluded'),
        ],
      },
      locale,
    );
    return { pdf, filename: `credit-note-${refund.creditNoteNumber}.pdf` };
  }

  /** What to put in the parcel: no prices. One shipment, or the whole order. */
  async packingSlip(orderId: string, shipmentId?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: { orderBy: { sku: 'asc' } },
        shipments: { include: { items: true } },
      },
    });
    if (!order) throw new NotFoundException(err('order.notFound'));
    const shipment = shipmentId
      ? order.shipments.find((row) => row.id === shipmentId)
      : undefined;
    if (shipmentId && !shipment)
      throw new NotFoundException(err('shipment.notFound'));
    const { locale, seller } = await this.context(order.locale);
    const say = (key: Parameters<typeof t>[0]) => t(key, {}, locale);
    const rows = order.items
      .map((item): Sheet['rows'][number] => {
        const quantity = shipment
          ? shipment.items
              .filter((line) => line.orderItemId === item.id)
              .reduce((sum, line) => sum + line.quantity, 0)
          : item.quantity - item.refundedQuantity;
        return [item.name, item.sku, String(quantity)];
      })
      .filter((row) => row[2] !== '0');
    const pdf = await renderSheet(
      {
        title: say('doc.packingSlip'),
        number: order.number,
        date: shipment?.shippedAt ?? order.createdAt,
        seller,
        meta: [
          [say('doc.date'), this.date(order.createdAt, locale)],
          ...(shipment?.trackingNumber
            ? ([
                [say('email.label.tracking'), shipment.trackingNumber],
              ] as Array<[string, string]>)
            : []),
        ],
        blocks: [[say('doc.shipTo'), addressLines(order.shippingAddress)]],
        columns: [say('doc.item'), 'SKU', say('doc.quantity')],
        rows,
        notes: order.customerNote
          ? [`${say('doc.note')}: ${order.customerNote}`]
          : [],
      },
      locale,
    );
    return { pdf, filename: `packing-slip-${order.number}.pdf` };
  }

  private async context(...preferred: Array<string | null | undefined>) {
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
    });
    return {
      locale: resolveLocale(...preferred, settings?.defaultLocale),
      currency: settings?.currency ?? 'EUR',
      seller: [
        settings?.storeName ?? 'AG Market',
        ...(settings?.storeAddress?.split('\n') ?? []),
        settings?.taxNumber ?? '',
        settings?.supportEmail ?? '',
      ].filter(Boolean),
    };
  }

  private date(value: Date, locale: StoreLocale) {
    return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
      dateStyle: 'medium',
    }).format(value);
  }
}

function renderSheet(sheet: Sheet, locale: StoreLocale): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const margin = 50;
    const doc = new PDFDocument({
      size: 'A4',
      margin,
      lang: locale,
      info: {
        Title: `${sheet.title} ${sheet.number}`,
        CreationDate: sheet.date,
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont(
      'regular',
      require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'),
    );
    doc.registerFont(
      'bold',
      require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf'),
    );

    const right = doc.page.width - margin;
    const width = right - margin;
    const half = width / 2;
    doc
      .font('bold')
      .fontSize(13)
      .text(sheet.seller[0] ?? '', margin, margin, { width: half - 10 });
    doc.font('regular').fontSize(9).fillColor('#555555');
    for (const line of sheet.seller.slice(1))
      doc.text(line, { width: half - 10 });
    const sellerEnd = doc.y;
    doc.font('bold').fontSize(18).fillColor('black');
    doc.text(sheet.title, margin + half, margin, {
      width: half,
      align: 'right',
    });
    doc.fontSize(11).text(sheet.number, { width: half, align: 'right' });
    doc.font('regular').fontSize(9);
    for (const [label, value] of sheet.meta)
      doc.text(`${label}: ${value}`, { width: half, align: 'right' });
    let y = Math.max(sellerEnd, doc.y) + 20;

    for (const [heading, lines] of sheet.blocks) {
      doc
        .font('bold')
        .fontSize(9)
        .fillColor('#555555')
        .text(heading, margin, y, { width });
      doc.font('regular').fontSize(11).fillColor('black');
      for (const line of lines) doc.text(line, { width });
      y = doc.y + 16;
    }

    const cols = [
      { x: margin, w: 250, align: 'left' as const },
      { x: margin + 255, w: 105, align: 'left' as const },
      { x: margin + 365, w: 45, align: 'right' as const },
      { x: margin + 415, w: width - 415, align: 'right' as const },
    ];
    const row = (cells: Array<string | undefined>, font: string) => {
      doc.font(font).fontSize(9).fillColor('black');
      const height =
        Math.max(
          ...cells.map((cell, i) =>
            doc.heightOfString(cell || ' ', { width: cols[i].w }),
          ),
        ) + 8;
      if (y + height > doc.page.height - margin - 20) {
        doc.addPage();
        y = margin;
      }
      cells.forEach((cell, i) =>
        doc.text(cell ?? '', cols[i].x, y + 4, {
          width: cols[i].w,
          align: cols[i].align,
        }),
      );
      y += height;
      doc
        .moveTo(margin, y)
        .lineTo(right, y)
        .lineWidth(0.5)
        .strokeColor('#DDDDDD')
        .stroke();
    };
    row(sheet.columns, 'bold');
    for (const cells of sheet.rows) row(cells, 'regular');
    if (sheet.total) row([sheet.total[0], '', '', sheet.total[1]], 'bold');
    y += 14;
    doc.font('regular').fontSize(9).fillColor('#555555');
    if (sheet.notes.length)
      doc.text(sheet.notes.join('\n\n'), margin, y, { width });
    doc.end();
  });
}
