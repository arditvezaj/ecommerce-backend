import { INTL_LOCALE, type StoreLocale } from '../../common/i18n/locale';
import { t } from '../../common/i18n/translate';
import { toNumber } from '../../common/utils/number';
import {
  buildSimpleEmail,
  type SimpleEmailInput,
} from '../../mail/simple-email';

export interface StatusEmailOrder {
  number: string;
  paymentStatus: string;
  customerName: string;
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    shippedQuantity: number;
    refundedQuantity: number;
  }>;
  shipments: Array<{
    id: string;
    carrier: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
    items: Array<{ orderItemId: string; quantity: number }>;
  }>;
  refunds: Array<{ id: string; amount: unknown }>;
}

/** Shipped, delivered, cancelled and refunded emails; `ref` is the shipment or refund id. */
export function buildOrderStatusEmail(
  kind: string,
  ref: string | undefined,
  order: StatusEmailOrder,
  store: { name: string; currency: string; locale: StoreLocale },
) {
  const { locale } = store;
  const { number } = order;
  const base = {
    locale,
    storeName: store.name,
    customerName: order.customerName,
  };
  const compose = (rest: Omit<SimpleEmailInput, keyof typeof base>) =>
    buildSimpleEmail({ ...base, ...rest });

  switch (kind) {
    case 'order-shipped': {
      const shipment = order.shipments.find((row) => row.id === ref);
      const partial = order.items.some(
        (item) => item.shippedQuantity + item.refundedQuantity < item.quantity,
      );
      const names = new Map(order.items.map((item) => [item.id, item.name]));
      return compose({
        subject: t('email.shipped.subject', { number }, locale),
        paragraphs: [
          t('email.shipped.body', { number }, locale),
          ...(partial ? [t('email.shipped.partial', {}, locale)] : []),
        ],
        rows: [
          ...(shipment?.carrier
            ? [
                {
                  label: t('email.label.carrier', {}, locale),
                  value: shipment.carrier,
                },
              ]
            : []),
          ...(shipment?.trackingNumber
            ? [
                {
                  label: t('email.label.tracking', {}, locale),
                  value: shipment.trackingNumber,
                },
              ]
            : []),
        ],
        list: shipment?.items.map(
          (line) => `${line.quantity} × ${names.get(line.orderItemId) ?? ''}`,
        ),
        button: shipment?.trackingUrl
          ? {
              label: t('email.button.track', {}, locale),
              url: shipment.trackingUrl,
            }
          : undefined,
      });
    }
    case 'order-delivered':
      return compose({
        subject: t('email.delivered.subject', { number }, locale),
        paragraphs: [t('email.delivered.body', { number }, locale)],
      });
    case 'order-cancelled':
      return compose({
        subject: t('email.cancelled.subject', { number }, locale),
        paragraphs: [
          t('email.cancelled.body', { number }, locale),
          ...(order.paymentStatus === 'REFUNDED'
            ? [t('email.cancelled.refunded', {}, locale)]
            : []),
        ],
      });
    case 'order-refunded': {
      const refund = order.refunds.find((row) => row.id === ref);
      const amount = new Intl.NumberFormat(INTL_LOCALE[locale], {
        style: 'currency',
        currency: store.currency,
      }).format(toNumber(refund?.amount));
      return compose({
        subject: t('email.refunded.subject', { number }, locale),
        paragraphs: [t('email.refunded.body', { number, amount }, locale)],
      });
    }
    default:
      throw new Error(`Unknown order email: ${kind}`);
  }
}
