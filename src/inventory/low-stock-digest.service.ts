import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { resolveLocale } from '../common/i18n/locale';
import { t } from '../common/i18n/translate';
import { JobsService } from '../common/jobs/jobs.service';
import { MailService } from '../mail/mail.service';
import { buildSimpleEmail } from '../mail/simple-email';
import { PermissionsService } from '../permissions/permissions.service';
import { PrismaService } from '../prisma/prisma.service';

const HOUR_MS = 3_600_000;
const SEND_HOUR = 7;
const MAX_LISTED = 100;

/** Local date and hour in the store's time zone (UTC when it is not a valid zone). */
export function localTime(now: Date, timeZone: string) {
  const parts = (zone: string) =>
    Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(now)
        .map((part) => [part.type, part.value]),
    );
  let value: Record<string, string>;
  try {
    value = parts(timeZone);
  } catch {
    value = parts('UTC');
  }
  return {
    day: `${value.year}-${value.month}-${value.day}`,
    hour: Number(value.hour),
  };
}

/** The "low stock digest" setting: one email each morning to staff who manage stock. */
@Injectable()
export class LowStockDigestService implements OnModuleInit {
  private readonly logger = new Logger(LowStockDigestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly mail: MailService,
    private readonly permissions: PermissionsService,
  ) {}

  onModuleInit() {
    this.jobs.register({
      name: 'low-stock-digest',
      everyMs: HOUR_MS,
      run: () => this.run(),
    });
  }

  async run(now = new Date()) {
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
    });
    if (!settings?.lowStockDigestEnabled || !this.mail.configured) return 0;
    const local = localTime(now, settings.timezone);
    const sent = settings.lowStockDigestSentAt;
    if (
      local.hour < SEND_HOUR ||
      (sent && localTime(sent, settings.timezone).day === local.day)
    )
      return 0;

    const where = {
      trackInventory: true,
      status: 'ACTIVE' as const,
      stock: { lte: this.prisma.product.fields.lowStockThreshold },
    };
    const [products, count, users] = await Promise.all([
      this.prisma.product.findMany({
        where,
        select: { name: true, sku: true, stock: true },
        orderBy: { stock: 'asc' },
        take: MAX_LISTED,
      }),
      this.prisma.product.count({ where }),
      this.prisma.user.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, email: true, name: true },
      }),
    ]);
    let delivered = 0;
    if (count) {
      const locale = resolveLocale(settings.defaultLocale);
      const subject = t(
        'email.digest.subject',
        { store: settings.storeName, count },
        locale,
      );
      for (const user of users) {
        const allowed = this.permissions.hasPermission(
          await this.permissions.resolveEffectivePermissions(user.id),
          'inventory',
          'update',
        );
        if (!allowed) continue;
        try {
          await this.mail.send({
            to: user.email,
            ...buildSimpleEmail({
              locale,
              storeName: settings.storeName,
              customerName: user.name,
              subject,
              paragraphs: [t('email.digest.body', {}, locale)],
              list: [
                ...products.map((p) => `${p.name} (${p.sku}): ${p.stock}`),
                ...(count > products.length
                  ? [`… +${count - products.length}`]
                  : []),
              ],
            }),
          });
          delivered += 1;
        } catch (error) {
          this.logger.warn(
            `Digest to one recipient failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      // Nothing got through (mail server down): try again next hour.
      if (!delivered) return 0;
    }
    await this.prisma.appSettings.update({
      where: { singleton: true },
      data: { lowStockDigestSentAt: now },
    });
    return delivered;
  }
}
