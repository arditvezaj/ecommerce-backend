import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { MailService } from '../../mail/mail.service';
import { PrismaService } from '../../prisma/prisma.service';
import { InvoicesService } from './invoices.service';
import { resolveLocale } from '../../common/i18n/locale';
import { OrderDocumentsService } from '../../orders/order-documents.service';
import { buildOrderConfirmationEmail } from './order-email';
import { buildOrderStatusEmail } from './order-status-email';

export const ORDER_CONFIRMATION = 'order-confirmation';

/** Wait before retry n (after the nth failed attempt); the last value repeats. */
export const RETRY_DELAYS_MS = [
  60_000,
  5 * 60_000,
  15 * 60_000,
  60 * 60_000,
  4 * 60 * 60_000,
];
/** A job left SENDING this long (worker crashed) is picked up again. */
const STALE_LOCK_MINUTES = 10;

export interface ClaimedEmailJob {
  id: string;
  orderId: string;
  kind: string;
  recipient: string;
  attempts: number;
  maxAttempts: number;
}

const pdfAttachment = (file: { filename: string; pdf: Buffer }) => ({
  filename: file.filename,
  content: file.pdf,
  contentType: 'application/pdf',
});

export const retryDelay = (attempts: number) =>
  RETRY_DELAYS_MS[Math.min(Math.max(attempts, 1), RETRY_DELAYS_MS.length) - 1];

/**
 * Order emails (confirmation, shipped, delivered, cancelled, refunded) through a Postgres outbox (EmailJob).
 *
 * Checkout inserts the job in its own transaction, so a job exists exactly
 * when an order does, and the unique (orderId, kind) key makes a second
 * enqueue a no-op. The worker claims due jobs with FOR UPDATE SKIP LOCKED
 * (safe with several API instances), sends, and marks them SENT; a SENT job
 * is never claimed again. Failures retry with backoff until maxAttempts, then
 * the job is FAILED. Every outcome is logged.
 */
@Injectable()
export class OrderEmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderEmailService.name);
  private timer?: NodeJS.Timeout;
  private draining?: Promise<unknown>;
  private again = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly invoices: InvoicesService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
    @Optional() private readonly documents?: OrderDocumentsService,
  ) {}

  private get enabled() {
    return this.config.get<string>('EMAIL_WORKER_ENABLED') !== 'false';
  }

  onModuleInit() {
    if (!this.enabled) {
      this.logger.log('Email worker disabled (EMAIL_WORKER_ENABLED=false).');
      return;
    }
    // Booted without a database (OpenAPI generation, contract tests).
    if (process.env.SKIP_PRISMA_CONNECT === 'true') return;
    const interval = Number(
      this.config.get<string>('EMAIL_WORKER_INTERVAL_MS') || 30_000,
    );
    this.timer = setInterval(() => this.kick(), interval);
    this.timer.unref();
    this.kick();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.draining;
  }

  /** Queues the confirmation inside the checkout transaction (idempotent). */
  async enqueueOrderConfirmation(
    tx: Prisma.TransactionClient,
    orderId: string,
    recipient: string,
  ) {
    await tx.emailJob.createMany({
      data: [{ orderId, kind: ORDER_CONFIRMATION, recipient }],
      skipDuplicates: true,
    });
  }

  /** Starts draining in the background; never blocks or throws. */
  kick() {
    if (!this.enabled) return;
    if (this.draining) {
      this.again = true;
      return;
    }
    this.draining = this.drain()
      .catch((error) =>
        this.logger.error(
          `Email worker error: ${error instanceof Error ? error.message : String(error)}`,
        ),
      )
      .finally(() => {
        this.draining = undefined;
        if (this.again) {
          this.again = false;
          this.kick();
        }
      });
  }

  /** Sends due jobs one by one; returns how many were processed. */
  async drain(limit = 25) {
    let processed = 0;
    while (processed < limit) {
      const job = await this.claim();
      if (!job) break;
      await this.process(job);
      processed++;
    }
    return processed;
  }

  /** Atomically takes one due job and marks it SENDING (attempts + 1). */
  async claim(): Promise<ClaimedEmailJob | null> {
    // Timestamps are stored as UTC without a zone (Prisma), so compare in UTC.
    const rows = await this.prisma.$queryRaw<ClaimedEmailJob[]>`
      UPDATE "EmailJob"
      SET "status" = 'SENDING',
          "lockedAt" = (now() AT TIME ZONE 'UTC'),
          "attempts" = "attempts" + 1,
          "updatedAt" = (now() AT TIME ZONE 'UTC')
      WHERE "id" = (
        SELECT "id" FROM "EmailJob"
        WHERE ("status" = 'PENDING'
               AND "nextAttemptAt" <= (now() AT TIME ZONE 'UTC'))
           OR ("status" = 'SENDING'
               AND "lockedAt" < (now() AT TIME ZONE 'UTC')
                               - make_interval(mins => ${STALE_LOCK_MINUTES}::int))
        ORDER BY "nextAttemptAt" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id", "orderId", "kind", "recipient", "attempts", "maxAttempts"`;
    return rows[0] ?? null;
  }

  async process(job: ClaimedEmailJob) {
    const tag = `${job.kind} order=${job.orderId} job=${job.id} attempt=${job.attempts}/${job.maxAttempts}`;
    if (!this.mail.configured) {
      await this.finish(job.id, {
        status: 'SKIPPED',
        lastError: 'SMTP is not configured.',
      });
      this.logger.warn(`Email skipped, SMTP not configured: ${tag}`);
      return;
    }
    try {
      const content =
        job.kind === ORDER_CONFIRMATION
          ? await this.confirmation(job.orderId)
          : await this.statusEmail(job);
      const { messageId } = await this.mail.send({
        to: job.recipient,
        ...content,
        messageId: this.messageId(job),
      });
      await this.finish(job.id, {
        status: 'SENT',
        sentAt: new Date(),
        messageId,
        lastError: null,
      });
      this.logger.log(`Email sent: ${tag} messageId=${messageId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (job.attempts >= job.maxAttempts) {
        await this.finish(job.id, { status: 'FAILED', lastError: message });
        this.logger.error(`Email failed permanently: ${tag}: ${message}`);
      } else {
        const delay = retryDelay(job.attempts);
        await this.finish(job.id, {
          status: 'PENDING',
          lastError: message,
          nextAttemptAt: new Date(Date.now() + delay),
        });
        this.logger.warn(
          `Email attempt failed, retrying in ${Math.round(delay / 1000)}s: ${tag}: ${message}`,
        );
      }
    }
  }

  private async confirmation(orderId: string) {
    const rendered = await this.invoices.render(orderId);
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { number: true },
    });
    const buyer = rendered.invoice.buyer as { name?: string } | null;
    return {
      ...buildOrderConfirmationEmail(rendered.document, {
        orderNumber: order.number,
        customerName: buyer?.name ?? '',
      }),
      attachments: [pdfAttachment(rendered)],
    };
  }

  /** Kinds are `<kind>` or `<kind>:<shipment or refund id>` (see queueOrderEmail). */
  private async statusEmail(job: ClaimedEmailJob) {
    const [kind, ref] = job.kind.split(':');
    const [order, settings] = await Promise.all([
      this.prisma.order.findUniqueOrThrow({
        where: { id: job.orderId },
        include: {
          customer: { select: { name: true } },
          items: true,
          shipments: { include: { items: true } },
          refunds: { select: { id: true, amount: true } },
        },
      }),
      this.prisma.appSettings.findUnique({ where: { singleton: true } }),
    ]);
    const content = buildOrderStatusEmail(
      kind,
      ref,
      { ...order, customerName: order.customer?.name ?? order.guestName ?? '' },
      {
        name: settings?.storeName ?? 'AG Market',
        currency: settings?.currency ?? 'EUR',
        locale: resolveLocale(order.locale, settings?.defaultLocale),
      },
    );
    const creditNote =
      kind === 'order-refunded' && ref
        ? await this.documents?.creditNote(ref)
        : undefined;
    return {
      ...content,
      attachments: creditNote ? [pdfAttachment(creditNote)] : undefined,
    };
  }

  /** Writes the outcome only while we still hold the job (status SENDING). */
  private finish(id: string, data: Prisma.EmailJobUpdateManyMutationInput) {
    return this.prisma.emailJob.updateMany({
      where: { id, status: 'SENDING' },
      data: { ...data, lockedAt: null },
    });
  }

  /** Same Message-ID on every attempt, so mail clients can drop duplicates. */
  private messageId(job: ClaimedEmailJob) {
    const from = this.config.get<string>('MAIL_FROM') ?? '';
    const domain = /@([^>\s]+)/.exec(from)?.[1] ?? 'localhost';
    return `<${job.kind.replace(':', '.')}.${job.orderId}@${domain}>`;
  }
}
