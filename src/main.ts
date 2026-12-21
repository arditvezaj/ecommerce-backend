import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { localizedValidationException } from './common/i18n/validation';
import { setupSwagger } from './swagger';

async function bootstrap() {
  // rawBody: the Stripe webhook verifies its signature over the exact bytes.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });

  // Uploaded images are shown by the dashboard, which is another origin;
  // helmet's default (same-origin) makes browsers block them there.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({
    origin: (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
      .split(',')
      .map((origin) => origin.trim()),
    credentials: true,
    // The dashboard reads the file name of downloads (invoice PDFs).
    exposedHeaders: ['Content-Disposition'],
  });
  // Served via Nest's adapter: 'express' is not a direct dependency, so a
  // direct import fails under pnpm's strict node_modules layout.
  app.useStaticAssets(process.env.UPLOAD_DIR ?? 'uploads', {
    prefix: process.env.UPLOAD_URL_PREFIX ?? '/uploads',
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      // Field errors in the language of Accept-Language (sq, en, de, sr).
      exceptionFactory: localizedValidationException,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());

  setupSwagger(app);

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
