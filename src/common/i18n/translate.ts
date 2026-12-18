import type { StoreLocale } from './locale';
import { MESSAGES, type MessageKey } from './messages';
import { currentLocale } from './request-locale';

export type MessageParams = Record<string, string | number>;

/** `key` in `locale` (default: the current request's language), placeholders filled. */
export function t(
  key: MessageKey,
  params?: MessageParams,
  locale: StoreLocale = currentLocale(),
): string {
  const copy: Partial<Record<StoreLocale, string>> = MESSAGES[key];
  const template = copy[locale] ?? MESSAGES[key].en;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Body for an HttpException: the message in the request's language, plus its stable key. */
export interface LocalizedErrorBody {
  errorKey: MessageKey;
  message: string;
  issues?: string[];
}

/** `throw new NotFoundException(err('brand.notFound'))` */
export const err = (
  key: MessageKey,
  params?: MessageParams,
): LocalizedErrorBody => ({ errorKey: key, message: t(key, params) });

/** A 400 body listing what is wrong; each issue should already be translated with `t()`. */
export const invalid = (
  issues: string[],
  key: MessageKey = 'errors.validationFailed',
): LocalizedErrorBody => ({ errorKey: key, message: t(key), issues });

/** An order status as a word for messages, e.g. "cancelled" / "e anuluar". */
export const orderStatusWord = (status: string): string => {
  const key = `orderStatus.${status}`;
  return key in MESSAGES ? t(key as MessageKey) : status.toLowerCase();
};
