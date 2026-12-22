import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Invoice, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { customerAccessSecret } from '../auth/customer-jwt.strategy';
import { StoreSettingsService } from '../common/store-settings.service';
import { isUuid } from '../common/store.types';
import {
  buildInvoiceDocument,
  type BuyerSnapshot,
  type InvoiceDocument,
  type SellerSnapshot,
} from './invoice-document';
import { renderInvoicePdf } from './invoice-pdf';
import { resolveLocale } from '../../common/i18n/locale';
import { LogoLoader } from './logo-loader';
import { err } from '../../common/i18n/translate';

export const INVOICE_SEQUENCE = 'invoice';
/** Lifetime of a signed invoice download link. */
export const INVOICE_LINK_TTL_SECONDS = 300;
const LINK_TYPE = 'invoice-download';

export const formatInvoiceNumber = (sequence: number, prefix = 'INV-') =>
  `${prefix}${String(sequence).padStart(6, '0')}`;

/**
 * Next value of a gapless counter. The upsert takes a row lock held until the
 * surrounding transaction ends: concurrent issuers queue behind it, and a
 * rollback gives the number back, so numbers are unique and never skipped.
 */
export async function nextSequenceValue(
  tx: Prisma.TransactionClient,
  name: string,
): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ value: number }>>`
    INSERT INTO "DocumentSequence" ("name", "value", "updatedAt")
    VALUES (${name}, 1, (now() AT TIME ZONE 'UTC'))
    ON CONFLICT ("name") DO UPDATE
      SET "value" = "DocumentSequence"."value" + 1, "updatedAt" = (now() AT TIME ZONE 'UTC')
    RETURNING "value"`;
  return Number(rows[0].value);
}

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

export interface RenderedInvoice {
  invoice: Invoice;
  document: InvoiceDocument;
  pdf: Buffer;
  filename: string;
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: StoreSettingsService,
    private readonly logos: LogoLoader,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Issues the order's invoice, or returns it if it already exists. The
   * number and date are assigned exactly once; the seller and buyer details
   * are frozen with it so later setting changes don't alter the document.
   */
  async issue(orderId: string): Promise<Invoice> {
    const existing = await this.prisma.invoice.findUnique({
      where: { orderId },
    });
    if (existing) return existing;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: orderId },
          select: {
            id: true,
            locale: true,
            shippingAddress: true,
            guestName: true,
            guestEmail: true,
            customer: { select: { name: true, email: true } },
          },
        });
        if (!order) throw new NotFoundException(err('order.notFound'));
        const settings = await tx.appSettings.findUnique({
          where: { singleton: true },
        });
        const shipName = (order.shippingAddress as Record<string, unknown>)
          ?.name;
        const seller: SellerSnapshot = {
          name: settings?.storeName ?? 'AG Market',
          address: settings?.storeAddress ?? null,
          taxNumber: settings?.taxNumber ?? null,
          email: settings?.supportEmail ?? null,
          logoUrl: settings?.storeLogoUrl ?? null,
          timezone: settings?.timezone ?? 'UTC',
        };
        const buyer: BuyerSnapshot = {
          name:
            order.customer?.name ??
            order.guestName ??
            (typeof shipName === 'string' ? shipName : ''),
          email: order.customer?.email ?? order.guestEmail ?? null,
        };
        // Taken last, so the counter row is locked for as short as possible.
        const sequence = await nextSequenceValue(tx, INVOICE_SEQUENCE);
        return tx.invoice.create({
          data: {
            orderId,
            sequence,
            number: formatInvoiceNumber(
              sequence,
              this.config.get<string>('INVOICE_NUMBER_PREFIX') ?? 'INV-',
            ),
            issuedAt: new Date(),
            locale: resolveLocale(order.locale, settings?.defaultLocale),
            currency: settings?.currency ?? 'EUR',
            seller: seller as unknown as Prisma.InputJsonValue,
            buyer: buyer as unknown as Prisma.InputJsonValue,
          },
        });
      });
    } catch (error) {
      // A concurrent call issued it first; ours rolled back (number released).
      if (isUniqueViolation(error)) {
        const winner = await this.prisma.invoice.findUnique({
          where: { orderId },
        });
        if (winner) return winner;
      }
      throw error;
    }
  }

  /** Renders the invoice PDF for any order (issuing the invoice if needed). */
  async render(orderId: string): Promise<RenderedInvoice> {
    const invoice = await this.issue(orderId);
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        // A stable order, so regenerating gives the identical file.
        items: { orderBy: [{ sku: 'asc' }, { id: 'asc' }] },
      },
    });
    const methods = await this.store.methodNames([order]);
    const document = buildInvoiceDocument({
      invoice,
      order,
      paymentMethodName: order.paymentMethodId
        ? methods.payment.get(order.paymentMethodId)
        : null,
      shippingMethodName: order.shippingMethodId
        ? methods.shipping.get(order.shippingMethodId)
        : null,
    });
    const pdf = await renderInvoicePdf(
      document,
      await this.logos.load(document.seller.logoUrl),
    );
    return {
      invoice,
      document,
      pdf,
      filename: `invoice-${invoice.number}.pdf`,
    };
  }

  /**
   * The invoice for one of the customer's own orders. Orders of other
   * customers are reported as missing (404), so ids cannot be probed.
   */
  async renderForCustomer(customerId: string, orderId: string) {
    const owned = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      select: { id: true },
    });
    if (!owned) throw new NotFoundException(err('order.notFound'));
    return this.render(orderId);
  }

  /**
   * The PDF of an invoice that was already issued, for staff. Never issues
   * one: orders without an invoice (created outside the app) answer 404, so
   * a download from the dashboard cannot hand out a new invoice number.
   */
  async renderIssued(orderId: string): Promise<RenderedInvoice> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { orderId },
      select: { id: true },
    });
    if (!invoice) {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true },
      });
      throw new NotFoundException(
        err(order ? 'invoice.notIssued' : 'order.notFound'),
      );
    }
    return this.render(orderId);
  }

  /** A short-lived link that downloads the invoice without the Bearer header. */
  async signedLink(customerId: string, orderId: string) {
    const owned = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      select: { id: true },
    });
    if (!owned) throw new NotFoundException(err('order.notFound'));
    return this.linkFor({ sub: orderId, cid: customerId, typ: LINK_TYPE });
  }

  /**
   * The same short-lived link for a guest order. The caller has already
   * checked the guest's order access token (StoreOrdersService.assertGuestAccess).
   */
  async signedGuestLink(orderId: string) {
    return this.linkFor({ sub: orderId, guest: true, typ: LINK_TYPE });
  }

  private async linkFor(payload: Record<string, unknown>) {
    const token = await this.jwt.signAsync(payload, {
      secret: customerAccessSecret(this.config),
      expiresIn: INVOICE_LINK_TTL_SECONDS,
    });
    const base = (
      this.config.get<string>('PUBLIC_BASE_URL') ?? 'http://localhost:3000'
    ).replace(/\/$/, '');
    return {
      url: `${base}/store/invoices/download?token=${encodeURIComponent(token)}`,
      expiresAt: new Date(
        Date.now() + INVOICE_LINK_TTL_SECONDS * 1000,
      ).toISOString(),
    };
  }

  /** Resolves a signed link; any invalid or expired token is a 404. */
  async renderFromToken(token: string | undefined) {
    let payload: { sub?: string; cid?: string; typ?: string; guest?: boolean };
    try {
      payload = await this.jwt.verifyAsync(token ?? '', {
        secret: customerAccessSecret(this.config),
      });
    } catch {
      throw new NotFoundException(err('invoice.linkInvalid'));
    }
    if (payload.typ !== LINK_TYPE || !isUuid(payload.sub)) {
      throw new NotFoundException(err('invoice.linkInvalid'));
    }
    if (payload.guest === true) return this.render(payload.sub);
    if (!isUuid(payload.cid)) {
      throw new NotFoundException(err('invoice.linkInvalid'));
    }
    return this.renderForCustomer(payload.cid, payload.sub);
  }
}
