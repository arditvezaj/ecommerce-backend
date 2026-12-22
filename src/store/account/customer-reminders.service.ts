import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { resolveLocale } from '../../common/i18n/locale';
import { localized } from '../../common/i18n/localize';
import { t } from '../../common/i18n/translate';
import { JobsService } from '../../common/jobs/jobs.service';
import { toNumber } from '../../common/utils/number';
import { MailService } from '../../mail/mail.service';
import { buildSimpleEmail } from '../../mail/simple-email';
import { PrismaService } from '../../prisma/prisma.service';
import { CustomerNotifierService } from '../../push/customer-notifier.service';
import { effectivePrice } from '../common/store-presenters';
import { appLink } from '../auth/customer-auth-codes.service';
import { isInStock } from './account.service';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Older carts are forgotten, not reminded. */
const MAX_CART_AGE_DAYS = 14;
const BATCH = 500;

/** Background messages to customers: stock and price alerts, and forgotten carts. */
@Injectable()
export class CustomerRemindersService implements OnModuleInit {
  private readonly logger = new Logger(CustomerRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly notifier: CustomerNotifierService,
    private readonly mail: MailService,
  ) {}

  onModuleInit() {
    this.jobs.register({
      name: 'stock-alerts',
      everyMs: 10 * MINUTE,
      run: () => this.sendAlerts(),
    });
    this.jobs.register({
      name: 'abandoned-carts',
      everyMs: 60 * MINUTE,
      run: () => this.remindCarts(),
    });
  }

  async sendAlerts() {
    const settings = await this.settings();
    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      const alerts = await this.prisma.stockAlert.findMany({
        where: {
          notifiedAt: null,
          customer: { status: 'ACTIVE' },
          product: { status: 'ACTIVE' },
        },
        include: { product: true, variant: true },
        orderBy: { id: 'asc' },
        take: BATCH,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const alert of alerts) {
        const { product, variant } = alert;
        const price =
          variant?.price !== null && variant?.price !== undefined
            ? toNumber(variant.price)
            : effectivePrice(product);
        const due =
          alert.type === 'BACK_IN_STOCK'
            ? isInStock(product, variant)
            : price < toNumber(alert.price);
        if (!due) continue;
        // Claimed first: an alert is never sent twice.
        const claimed = await this.prisma.stockAlert.updateMany({
          where: { id: alert.id, notifiedAt: null },
          data: { notifiedAt: new Date() },
        });
        if (!claimed.count) continue;
        const name = variant
          ? `${product.name} (${variant.name})`
          : product.name;
        await this.notifier.notify(alert.customerId, {
          text:
            alert.type === 'BACK_IN_STOCK'
              ? { key: 'backInStock', params: { name } }
              : {
                  key: 'priceDrop',
                  params: {
                    name,
                    price: `${price.toFixed(2)} ${settings?.currency ?? 'EUR'}`,
                  },
                },
          module: 'products',
          targetId: product.id,
          data: { productId: product.id, slug: product.slug },
        });
        sent += 1;
      }
      if (alerts.length < BATCH) return sent;
      cursor = alerts[alerts.length - 1].id;
    }
  }

  /** Once per forgotten cart, and only to customers who agreed to offers. */
  async remindCarts(now = new Date()) {
    const settings = await this.settings();
    if (!settings?.abandonedCartEnabled) return 0;
    const idleSince = new Date(
      now.getTime() - settings.abandonedCartHours * 60 * MINUTE,
    );
    const oldest = new Date(
      now.getTime() -
        settings.abandonedCartHours * 60 * MINUTE -
        MAX_CART_AGE_DAYS * DAY,
    );
    const customers = await this.prisma.customer.findMany({
      where: {
        status: 'ACTIVE',
        marketingOptInAt: { not: null },
        cartItems: {
          some: { updatedAt: { gte: oldest } },
          none: { updatedAt: { gt: idleSince } },
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
        cartReminderAt: true,
        cartItems: {
          orderBy: { updatedAt: 'desc' },
          select: {
            quantity: true,
            updatedAt: true,
            product: {
              select: { name: true, translations: true, status: true },
            },
          },
        },
        pushTokens: { take: 1, select: { locale: true } },
      },
      take: 2 * BATCH,
      orderBy: { cartReminderAt: { sort: 'asc', nulls: 'first' } },
    });
    let sent = 0;
    for (const customer of customers) {
      const changed = customer.cartItems[0]?.updatedAt;
      const items = customer.cartItems.filter(
        (item) => item.product.status === 'ACTIVE',
      );
      if (
        !changed ||
        !items.length ||
        (customer.cartReminderAt && customer.cartReminderAt >= changed)
      )
        continue;
      const claimed = await this.prisma.customer.updateMany({
        where: { id: customer.id, cartReminderAt: customer.cartReminderAt },
        data: { cartReminderAt: now },
      });
      if (!claimed.count) continue;
      sent += 1;
      await this.notifier.notify(customer.id, {
        text: {
          key: 'cartReminder',
          params: {
            count: items.reduce((sum, item) => sum + item.quantity, 0),
          },
        },
        module: 'cart',
      });
      if (!this.mail.configured) continue;
      const locale = resolveLocale(
        customer.pushTokens[0]?.locale,
        settings.defaultLocale,
      );
      try {
        await this.mail.send({
          to: customer.email,
          ...buildSimpleEmail({
            locale,
            storeName: settings.storeName,
            customerName: customer.name,
            subject: t(
              'email.cart.subject',
              { store: settings.storeName },
              locale,
            ),
            paragraphs: [
              t('email.cart.body', {}, locale),
              t('email.marketing.optOut', {}, locale),
            ],
            list: items.map(
              (item) =>
                `${item.quantity} × ${localized(item.product, ['name'], locale).name}`,
            ),
            button: {
              label: t('email.cart.button', {}, locale),
              url: appLink(process.env.APP_DEEP_LINK_BASE, 'cart'),
            },
          }),
        });
      } catch (error) {
        this.logger.warn(
          `Cart reminder email failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return sent;
  }

  private settings() {
    return this.prisma.appSettings.findUnique({ where: { singleton: true } });
  }
}
