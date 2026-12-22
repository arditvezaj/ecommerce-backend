import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { reportError } from '../../config/monitoring';
import { Prisma } from '@prisma/client';
import { ERROR_CODES } from '../constants';
import type { StoreLocale } from '../i18n/locale';
import { isMessageKey, type MessageKey } from '../i18n/messages';
import { localeFromHeader } from '../i18n/request-locale';
import { t } from '../i18n/translate';
import type { RequestWithContext } from '../types';

type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

interface NormalizedError {
  status: number;
  code: ErrorCode;
  errorKey: MessageKey;
  message: string;
  issues?: unknown;
}

/** Message key for an exception that did not bring one (Nest, Passport, Multer, Throttler…). */
const GENERIC_KEYS: Record<number, MessageKey> = {
  [HttpStatus.BAD_REQUEST]: 'errors.badRequest',
  [HttpStatus.UNAUTHORIZED]: 'errors.unauthorized',
  [HttpStatus.FORBIDDEN]: 'errors.forbidden',
  [HttpStatus.NOT_FOUND]: 'errors.notFound',
  [HttpStatus.CONFLICT]: 'errors.conflict',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'errors.payloadTooLarge',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'errors.unsupportedMediaType',
  [HttpStatus.TOO_MANY_REQUESTS]: 'errors.tooManyRequests',
};

/**
 * Every error leaves the API as `{ code, errorKey, message, issues?, requestId }`.
 * `message` and `issues` are in the language the request's Accept-Language asks
 * for (sq, en, de or sr; English otherwise). `errorKey` is stable across
 * languages, for clients that branch on the exact error.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithContext>();
    const response = ctx.getResponse<Response>();
    const locale = localeFromHeader(request.headers['accept-language']);
    const normalized = this.normalize(exception, locale);

    if (normalized.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      reportError(exception, request.requestId);
      this.logger.error(
        JSON.stringify({
          requestId: request.requestId,
          path: request.originalUrl,
          method: request.method,
          error: exception instanceof Error ? exception.message : exception,
          stack: exception instanceof Error ? exception.stack : undefined,
        }),
      );
    }

    response.setHeader('Content-Language', locale);
    response.status(normalized.status).json({
      code: normalized.code,
      errorKey: normalized.errorKey,
      message: normalized.message,
      issues: normalized.issues,
      requestId: request.requestId,
    });
  }

  private normalize(exception: unknown, locale: StoreLocale): NormalizedError {
    const keyed = (
      status: number,
      code: ErrorCode,
      errorKey: MessageKey,
      issues?: unknown,
    ): NormalizedError => ({
      status,
      code,
      errorKey,
      message: t(errorKey, undefined, locale),
      issues,
    });

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002')
        return keyed(
          HttpStatus.CONFLICT,
          ERROR_CODES.CONFLICT,
          'errors.uniqueConflict',
          exception.meta,
        );
      if (exception.code === 'P2003')
        return keyed(
          HttpStatus.CONFLICT,
          ERROR_CODES.CONFLICT,
          'errors.referenced',
          exception.meta,
        );
      if (exception.code === 'P2034')
        return keyed(
          HttpStatus.CONFLICT,
          ERROR_CODES.CONFLICT,
          'errors.concurrentUpdate',
        );
      if (exception.code === 'P2025')
        return keyed(
          HttpStatus.NOT_FOUND,
          ERROR_CODES.NOT_FOUND,
          'errors.recordNotFound',
        );
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = this.mapCode(status, exception);
      const body = exception.getResponse();
      const responseBody =
        typeof body === 'object' && body
          ? (body as Record<string, unknown>)
          : undefined;

      // Our own errors: already translated when they were thrown (see err()).
      if (responseBody && isMessageKey(responseBody.errorKey)) {
        return {
          status,
          code,
          errorKey: responseBody.errorKey,
          message:
            typeof responseBody.message === 'string'
              ? responseBody.message
              : t(responseBody.errorKey, undefined, locale),
          issues: responseBody.issues,
        };
      }

      const rawMessage = responseBody?.['message'] ?? exception.message;
      if (Array.isArray(rawMessage)) {
        // A ValidationPipe without the localized factory (e.g. one built in a test).
        return keyed(status, code, 'errors.validationFailed', rawMessage);
      }

      // ParseUUIDPipe: "Validation failed (uuid is expected)".
      if (
        status === HttpStatus.BAD_REQUEST &&
        /uuid is expected/i.test(String(rawMessage))
      ) {
        return keyed(status, code, 'errors.invalidId');
      }

      const genericKey = GENERIC_KEYS[status];
      if (genericKey) return keyed(status, code, genericKey);
      if (status < 500) {
        return {
          status,
          code,
          errorKey: 'errors.badRequest',
          message: String(rawMessage),
        };
      }
    }

    return keyed(
      HttpStatus.INTERNAL_SERVER_ERROR,
      ERROR_CODES.SERVER_ERROR,
      'errors.server',
    );
  }

  private mapCode(status: number, exception: HttpException): ErrorCode {
    if (exception instanceof UnauthorizedException)
      return ERROR_CODES.UNAUTHORIZED;
    if (exception instanceof ForbiddenException) return ERROR_CODES.FORBIDDEN;
    if (exception instanceof NotFoundException) return ERROR_CODES.NOT_FOUND;
    if (exception instanceof ConflictException) return ERROR_CODES.CONFLICT;
    if (status === HttpStatus.BAD_REQUEST) return ERROR_CODES.VALIDATION_ERROR;
    return ERROR_CODES.SERVER_ERROR;
  }
}
