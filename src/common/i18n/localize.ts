import type { StoreLocale } from './locale';
import { requestedLocale } from './request-locale';

/**
 * `row` with the given text fields in `locale` (default: the language the
 * request asked for) where a translation exists. The columns themselves hold
 * the store's own language and are used for anything not translated.
 */
export function localized<T extends { translations?: unknown }>(
  row: T,
  fields: ReadonlyArray<keyof T & string>,
  locale: StoreLocale | null = requestedLocale(),
): T {
  const all = row.translations;
  if (!locale || !all || typeof all !== 'object') return row;
  const copy = (all as Record<string, unknown>)[locale];
  if (!copy || typeof copy !== 'object') return row;
  const result = { ...row };
  for (const field of fields) {
    const value = (copy as Record<string, unknown>)[field];
    if (typeof value === 'string' && value.trim())
      (result as Record<string, unknown>)[field] = value;
  }
  return result;
}

export const CATEGORY_TEXT = ['name', 'description'] as const;

export const PRODUCT_TEXT = [
  'name',
  'shortDescription',
  'description',
  'seoTitle',
  'seoDescription',
] as const;
