import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { rmSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { localizedValidationException } from '../src/common/i18n/validation';

/** Responses and Prisma rows are only inspected, so they stay untyped. */
export type Body = any;

export interface SentMail {
  to: string;
  subject: string;
  text?: string;
}

export const testDatabaseUrl = process.env.TEST_DATABASE_URL;
/** The database suites are skipped without TEST_DATABASE_URL. */
export const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

/**
 * The whole API against TEST_DATABASE_URL, a migrated and seeded throwaway
 * database. Mail is collected instead of sent; background jobs don't run.
 */
export async function startApp(overrides: { stripe?: object } = {}) {
  const uploads = join(__dirname, `../.e2e-uploads-${randomUUID()}`);
  Object.assign(process.env, {
    DATABASE_URL: testDatabaseUrl,
    BACKGROUND_JOBS_ENABLED: 'false',
    RATE_LIMIT_MAX: '100000',
    UPLOAD_DIR: uploads,
    GOOGLE_CLIENT_IDS: 'e2e-google-client',
  });
  process.env.JWT_ACCESS_SECRET ??= 'e2e-access-secret-0123456789-0123456789';
  process.env.JWT_REFRESH_SECRET ??= 'e2e-refresh-secret-0123456789-0123456789';
  // Loaded late: some modules read the environment when they are imported.
  const load = (path: string) => jest.requireActual<Body>(path);
  const mails: SentMail[] = [];
  let builder = Test.createTestingModule({
    imports: [load('../src/app.module').AppModule],
  })
    .overrideProvider(load('../src/mail/mail.service').MailService)
    .useValue({
      configured: true,
      send: (mail: SentMail) => {
        mails.push(mail);
        return Promise.resolve();
      },
    });
  if (overrides.stripe) {
    builder = builder
      .overrideProvider(load('../src/payments/stripe.gateway').StripeGateway)
      .useValue(overrides.stripe);
  }
  const module = await builder.compile();
  const app = module.createNestApplication<NestExpressApplication>({
    rawBody: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      exceptionFactory: localizedValidationException,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.init();

  /** Expects `status`, or any success; the error shows what came back. */
  const call = async (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: unknown,
    token?: string,
    status?: number,
  ): Promise<Body> => {
    const req = request(app.getHttpServer())[method](path);
    if (token) void req.set('Authorization', `Bearer ${token}`);
    const res = await (body === undefined ? req : req.send(body as object));
    if (status ? res.status !== status : res.status >= 300)
      throw new Error(
        `${method} ${path} → ${res.status}: ${JSON.stringify(res.body)}`,
      );
    return res.body;
  };
  return {
    app,
    call,
    mails,
    get: <T = Body>(path: string, name: string): T =>
      app.get<T>(load(`../src/${path}`)[name]),
    prisma: app.get<Body>(load('../src/prisma/prisma.service').PrismaService),
    close: async () => {
      await app.close();
      rmSync(uploads, { recursive: true, force: true });
    },
  };
}
