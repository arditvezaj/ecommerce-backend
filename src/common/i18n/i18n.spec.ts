import {
  ArgumentsHost,
  BadRequestException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { IsEmail, IsIn, IsString, MaxLength } from 'class-validator';
import { HttpExceptionFilter } from '../filters/http-exception.filter';
import { SUPPORTED_LOCALES } from './locale';
import { MESSAGES } from './messages';
import {
  localizeNotification,
  NOTIFICATION_KEYS,
  notificationColumns,
} from './notifications';
import {
  currentLocale,
  localeFromHeader,
  requestedLocale,
  runWithLocale,
} from './request-locale';
import { err, invalid, orderStatusWord, t } from './translate';
import { localizedValidationException } from './validation';

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe('message catalogue', () => {
  it('has every message in every language, with the same placeholders', () => {
    for (const [key, copy] of Object.entries(MESSAGES)) {
      for (const locale of SUPPORTED_LOCALES) {
        const text = (copy as Record<string, string>)[locale];
        expect({ key, locale, ok: Boolean(text?.trim()) }).toEqual({
          key,
          locale,
          ok: true,
        });
        expect({ key, locale, vars: placeholders(text) }).toEqual({
          key,
          locale,
          vars: placeholders(copy.en),
        });
      }
    }
  });
});

describe('t()', () => {
  it('translates into the given language and fills placeholders', () => {
    expect(t('cart.onlyLeft', { count: 3 }, 'de')).toBe(
      'Nur noch 3 auf Lager.',
    );
    expect(t('cart.onlyLeft', { count: 3 }, 'sq')).toBe(
      'Kanë mbetur vetëm 3 në stok.',
    );
    expect(t('brand.notFound', undefined, 'sr')).toBe('Brend nije pronađen.');
  });

  it('uses the request language, and English outside a request', () => {
    expect(currentLocale()).toBe('en');
    expect(t('order.notFound')).toBe('Order not found.');
    runWithLocale('de', () => {
      expect(t('order.notFound')).toBe('Bestellung nicht gefunden.');
      expect(err('order.notFound')).toEqual({
        errorKey: 'order.notFound',
        message: 'Bestellung nicht gefunden.',
      });
      expect(orderStatusWord('CANCELLED')).toBe('storniert');
    });
  });

  it('reads the language from Accept-Language, falling back to English', () => {
    expect(localeFromHeader('de-DE,de;q=0.9')).toBe('de');
    expect(localeFromHeader('sr-Latn-RS')).toBe('sr');
    expect(localeFromHeader('fr-FR')).toBe('en');
    expect(localeFromHeader(undefined)).toBe('en');
  });
});

class SignUpDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MaxLength(5)
  name!: string;

  @IsIn(['sq', 'en'])
  language!: string;
}

describe('localized validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    exceptionFactory: localizedValidationException,
  });
  const validate = (value: object) =>
    pipe.transform(value, { type: 'body', metatype: SignUpDto });

  it('describes each failed rule in the request language', async () => {
    const error = await runWithLocale('de', () =>
      validate({ email: 'nope', name: 'Too long', language: 'fr' }).catch(
        (caught: unknown) => caught,
      ),
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toEqual({
      errorKey: 'errors.validationFailed',
      message: 'Einige Angaben sind ungültig.',
      issues: [
        'email muss eine gültige E-Mail-Adresse sein.',
        'name darf höchstens 5 Zeichen lang sein.',
        'language muss einer der folgenden Werte sein: sq, en.',
      ],
    });
  });

  it('reports a missing field once, as required', async () => {
    const error = await runWithLocale('sq', () =>
      validate({ email: 'a@b.co', language: 'sq' }).catch(
        (caught: unknown) => caught,
      ),
    );
    expect((error as BadRequestException).getResponse()).toMatchObject({
      issues: ['name është i detyrueshëm.'],
    });
  });
});

describe('HttpExceptionFilter', () => {
  const filter = new HttpExceptionFilter();
  const respond = (exception: unknown, acceptLanguage?: string) => {
    const response = {
      statusCode: 0,
      body: undefined as unknown,
      headers: {} as Record<string, string>,
      setHeader(name: string, value: string) {
        this.headers[name] = value;
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: unknown) {
        this.body = body;
      },
    };
    const request = {
      headers: acceptLanguage ? { 'accept-language': acceptLanguage } : {},
      requestId: 'req-1',
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;
    filter.catch(exception, host);
    return response;
  };

  it('passes our own keyed errors through', () => {
    const exception = runWithLocale(
      'sr',
      () => new NotFoundException(err('brand.notFound')),
    );
    const response = respond(exception, 'sr');
    expect(response.statusCode).toBe(404);
    expect(response.headers['Content-Language']).toBe('sr');
    expect(response.body).toEqual({
      code: 'NOT_FOUND',
      errorKey: 'brand.notFound',
      message: 'Brend nije pronađen.',
      issues: undefined,
      requestId: 'req-1',
    });
  });

  it('keeps issues on validation errors', () => {
    const exception = runWithLocale(
      'de',
      () =>
        new BadRequestException(
          invalid([t('cart.empty')], 'errors.checkoutFailed'),
        ),
    );
    expect(respond(exception, 'de').body).toMatchObject({
      code: 'VALIDATION_ERROR',
      errorKey: 'errors.checkoutFailed',
      message: 'Die Bestellung kann nicht abgeschlossen werden.',
      issues: ['Ihr Warenkorb ist leer.'],
    });
  });

  it('translates framework errors that carry no key', () => {
    expect(respond(new ThrottlerException(), 'sq').body).toMatchObject({
      errorKey: 'errors.tooManyRequests',
      message: 'Shumë kërkesa. Prisni pak dhe provoni përsëri.',
    });
    expect(
      respond(
        new BadRequestException('Validation failed (uuid is expected)'),
        'de',
      ).body,
    ).toMatchObject({
      errorKey: 'errors.invalidId',
      message: 'Die angegebene ID ist ungültig.',
    });
    expect(
      respond(new NotFoundException('Cannot GET /nope'), 'sr').body,
    ).toMatchObject({ errorKey: 'errors.notFound' });
  });

  it('translates database errors and hides unexpected ones', () => {
    const unique = new Prisma.PrismaClientKnownRequestError('dup', {
      code: 'P2002',
      clientVersion: 'test',
    });
    expect(respond(unique, 'de').body).toMatchObject({
      code: 'CONFLICT',
      errorKey: 'errors.uniqueConflict',
      message: 'Ein Datensatz mit diesem eindeutigen Wert existiert bereits.',
    });
    expect(respond(new Error('boom')).body).toMatchObject({
      code: 'SERVER_ERROR',
      errorKey: 'errors.server',
      message: 'An unexpected server error occurred.',
    });
  });
});

describe('notifications', () => {
  it('has a title and body for every notification', () => {
    for (const key of NOTIFICATION_KEYS) {
      expect(Object.hasOwn(MESSAGES, `notify.${key}.title`)).toBe(true);
      expect(Object.hasOwn(MESSAGES, `notify.${key}.body`)).toBe(true);
    }
  });

  it('stores the key and values, with an English copy', () => {
    expect(
      notificationColumns({
        key: 'lowStock',
        params: { name: 'Tenda', count: 2 },
      }),
    ).toEqual({
      title: 'Low stock',
      body: 'Tenda: 2 left.',
      messageKey: 'lowStock',
      messageParams: { name: 'Tenda', count: 2 },
    });
  });

  it("shows system notifications in the reader's language", () => {
    const stored = {
      title: 'New order',
      body: 'Order ORD-7 is waiting to be packed. Items: 3.',
      messageKey: 'newOrder',
      messageParams: { number: 'ORD-7', count: 3 },
    };
    expect(localizeNotification(stored, 'sq')).toEqual({
      title: 'Porosi e re',
      body: 'Porosia ORD-7 pret të paketohet. Artikuj: 3.',
    });
    runWithLocale('de', () =>
      expect(localizeNotification(stored).title).toBe('Neue Bestellung'),
    );
  });

  it('shows notifications written by staff exactly as written', () => {
    const typed = { title: 'Inventar', body: 'Bitte zählen', messageKey: null };
    expect(localizeNotification(typed, 'sr')).toEqual({
      title: 'Inventar',
      body: 'Bitte zählen',
    });
  });

  it('remembers only a language the request actually asked for', () => {
    expect(requestedLocale()).toBeNull();
    runWithLocale('sr', () => expect(requestedLocale()).toBe('sr'));
    runWithLocale(null, () => {
      expect(requestedLocale()).toBeNull();
      expect(currentLocale()).toBe('en');
    });
  });
});
