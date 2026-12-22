import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SUPPORTED_LOCALES } from './locale';
import { err } from './translate';

const MAX_TEXT = 50_000;

/**
 * Translations from a request, reduced to known languages and `fields`:
 * `{ "de": { "name": "…" } }`. Empty texts are dropped (the original is
 * shown). `null` clears them all; `undefined` leaves them as they are.
 */
export function cleanTranslations(
  input: Record<string, unknown> | null | undefined,
  fields: readonly string[],
) {
  if (input === undefined) return undefined;
  if (input === null) return Prisma.DbNull;
  const result: Record<string, Record<string, string>> = {};
  for (const locale of SUPPORTED_LOCALES) {
    const copy = input[locale];
    if (!copy || typeof copy !== 'object') continue;
    const texts: Record<string, string> = {};
    for (const field of fields) {
      const value = (copy as Record<string, unknown>)[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'string' || value.length > MAX_TEXT)
        throw new BadRequestException(err('errors.badRequest'));
      if (value.trim()) texts[field] = value.trim();
    }
    if (Object.keys(texts).length) result[locale] = texts;
  }
  return Object.keys(result).length
    ? (result as Prisma.InputJsonValue)
    : Prisma.DbNull;
}
