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
import { Prisma } from '@prisma/client';
import { ERROR_CODES } from '../constants';
import type { RequestWithContext } from '../types';

type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithContext>();
    const response = ctx.getResponse<Response>();
    const normalized = this.normalize(exception);

    if (normalized.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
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

    response.status(normalized.status).json({
      code: normalized.code,
      message: normalized.message,
      issues: normalized.issues,
      requestId: request.requestId,
    });
  }

  private normalize(exception: unknown): {
    status: number;
    code: ErrorCode;
    message: string;
    issues?: unknown;
  } {
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return {
          status: HttpStatus.CONFLICT,
          code: ERROR_CODES.CONFLICT,
          message: 'A record with the supplied unique value already exists.',
          issues: exception.meta,
        };
      }

      if (exception.code === 'P2003') {
        return {
          status: HttpStatus.CONFLICT,
          code: ERROR_CODES.CONFLICT,
          message: 'The record is referenced by other records.',
          issues: exception.meta,
        };
      }

      if (exception.code === 'P2034') {
        return {
          status: HttpStatus.CONFLICT,
          code: ERROR_CODES.CONFLICT,
          message:
            'The request conflicted with a concurrent update. Please retry.',
        };
      }

      if (exception.code === 'P2025') {
        return {
          status: HttpStatus.NOT_FOUND,
          code: ERROR_CODES.NOT_FOUND,
          message: 'The requested record was not found.',
        };
      }
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const responseBody = typeof body === 'object' && body ? body : undefined;
      const rawMessage = responseBody?.['message'] ?? exception.message;
      const issues = Array.isArray(rawMessage)
        ? rawMessage
        : responseBody?.['issues'];

      return {
        status,
        code: this.mapCode(status, exception),
        message: Array.isArray(rawMessage)
          ? 'Validation failed.'
          : String(rawMessage),
        issues,
      };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ERROR_CODES.SERVER_ERROR,
      message: 'An unexpected server error occurred.',
    };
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
