import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import type { RequestWithContext } from '../types';

@Injectable()
export class RequestLoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: RequestWithContext, res: Response, next: NextFunction) {
    const startedAt = Date.now();

    res.on('finish', () => {
      this.logger.log(
        JSON.stringify({
          requestId: req.requestId,
          method: req.method,
          // Signed download links carry a token in the query: keep it out of logs.
          path: req.originalUrl.replace(/([?&]token=)[^&]*/g, '$1[redacted]'),
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
          userId: req.user?.id,
        }),
      );
    });

    next();
  }
}
