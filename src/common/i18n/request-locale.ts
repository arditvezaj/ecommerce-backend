import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { parseLocale, type StoreLocale } from './locale';

/** Language for API messages when the request names none we support. */
export const FALLBACK_LOCALE: StoreLocale = 'en';

// Holds the supported language the request asked for, or null when it named none.
const storage = new AsyncLocalStorage<StoreLocale | null>();

/** The supported language an Accept-Language header asks for, else English. */
export const localeFromHeader = (
  header: string | string[] | undefined,
): StoreLocale =>
  parseLocale(Array.isArray(header) ? header.join(',') : header) ??
  FALLBACK_LOCALE;

/** Runs `fn` with `locale` as the language for `t()`, including async work it starts. */
export const runWithLocale = <T>(locale: StoreLocale | null, fn: () => T): T =>
  storage.run(locale, fn);

/** Language of the request being handled; English outside a request (jobs, tests). */
export const currentLocale = (): StoreLocale =>
  storage.getStore() ?? FALLBACK_LOCALE;

/**
 * The language the current request explicitly asked for, or null. For saving
 * someone's preference (e.g. a push device), where English-by-default would be wrong.
 */
export const requestedLocale = (): StoreLocale | null =>
  storage.getStore() ?? null;

/**
 * Reads Accept-Language once per request, so errors and messages built
 * anywhere while handling it come out in the customer's or staff member's
 * language.
 */
@Injectable()
export class RequestLocaleMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction) {
    const header = request.headers['accept-language'];
    response.setHeader('Content-Language', localeFromHeader(header));
    runWithLocale(
      parseLocale(Array.isArray(header) ? header.join(',') : header),
      next,
    );
  }
}
