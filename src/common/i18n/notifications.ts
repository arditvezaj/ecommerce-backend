import type { Prisma } from '@prisma/client';
import type { StoreLocale } from './locale';
import type { MessageKey } from './messages';
import { currentLocale } from './request-locale';
import { t, type MessageParams } from './translate';

/** System notifications; each has `notify.<key>.title` and `.body` in MESSAGES. */
export const NOTIFICATION_KEYS = [
  'orderReceived',
  'orderConfirmed',
  'orderShipped',
  'orderDelivered',
  'orderCancelled',
  'orderRefunded',
  'newOrder',
  'refundRequest',
  'lowStock',
  'outOfStock',
  'paymentReceived',
  'paymentFailed',
  'orderShippedTracked',
  'orderPartRefunded',
  'approvalNeeded',
  'returnRequested',
  'returnApproved',
  'returnRejected',
  'returnReceived',
  'paymentDispute',
  'orderAssigned',
  'backInStock',
  'priceDrop',
  'cartReminder',
  'supportReply',
  'supportTicket',
  'reviewReply',
  'pointsEarned',
] as const;

export type NotificationKey = (typeof NOTIFICATION_KEYS)[number];

/** What a system notification says, independent of language. */
export interface NotificationText {
  key: NotificationKey;
  params?: MessageParams;
}

export interface RenderedNotification {
  title: string;
  body: string;
}

const isNotificationKey = (value: unknown): value is NotificationKey =>
  typeof value === 'string' &&
  (NOTIFICATION_KEYS as readonly string[]).includes(value);

// Every key has both entries; the catalogue test checks it.
const part = (key: NotificationKey, field: 'title' | 'body') =>
  `notify.${key}.${field}` as MessageKey;

/** Title and body of a notification in `locale`. */
export const renderNotification = (
  text: NotificationText,
  locale: StoreLocale,
): RenderedNotification => ({
  title: t(part(text.key, 'title'), text.params, locale),
  body: t(part(text.key, 'body'), text.params, locale),
});

/**
 * Columns to store for a system notification: the key and values, so each
 * reader sees it in their own language, plus an English copy in title/body
 * for search, audit labels and older clients.
 */
export const notificationColumns = (text: NotificationText) => ({
  ...renderNotification(text, 'en'),
  messageKey: text.key,
  messageParams: (text.params ?? {}) as Prisma.InputJsonValue,
});

/**
 * A stored notification's title and body in `locale` (default: the current
 * request's language). Notifications written by staff have no key and are
 * shown exactly as written.
 */
export function localizeNotification(
  row: {
    title: string;
    body: string;
    messageKey?: string | null;
    messageParams?: Prisma.JsonValue | null;
  },
  locale: StoreLocale = currentLocale(),
): RenderedNotification {
  if (!isNotificationKey(row.messageKey)) {
    return { title: row.title, body: row.body };
  }
  const stored = row.messageParams;
  const params: MessageParams = {};
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [name, value] of Object.entries(stored)) {
      if (typeof value === 'string' || typeof value === 'number') {
        params[name] = value;
      }
    }
  }
  return renderNotification({ key: row.messageKey, params }, locale);
}
