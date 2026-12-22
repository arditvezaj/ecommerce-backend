import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { localizedValidationException } from './common/i18n/validation';
import { initMonitoring } from './config/monitoring';
import { setupSwagger } from './swagger';

async function bootstrap() {
  initMonitoring();
  // rawBody: the Stripe webhook verifies its signature over the exact bytes.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });

  // Finish running requests and jobs when the container is stopped.
  app.enableShutdownHooks();
  // Behind a reverse proxy: how many proxies to trust for the client's IP,
  // which rate limits are counted by. Never set it without a proxy.
  const proxies = Number(process.env.TRUST_PROXY ?? 0);
  if (proxies > 0) app.set('trust proxy', proxies);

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

  // The API contract is public only where that is wanted.
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.SWAGGER_ENABLED === 'true'
  ) {
    setupSwagger(app);
  }

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
