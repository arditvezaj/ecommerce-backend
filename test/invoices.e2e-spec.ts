import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { CustomerJwtStrategy } from '../src/store/auth/customer-jwt.strategy';
import { StoreSettingsService } from '../src/store/common/store-settings.service';
import { InvoicesService } from '../src/store/invoices/invoices.service';
import { LogoLoader } from '../src/store/invoices/logo-loader';
import {
  StoreInvoiceLinksController,
  StoreInvoicesController,
} from '../src/store/invoices/store-invoices.controller';

const SECRET = 'e2e-customer-secret';
const OWNER = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const MISSING_ID = '44444444-4444-4444-8444-444444444444';

const order = {
  id: ORDER_ID,
  number: 'ORD-20261215-ABC123',
  customerId: OWNER,
  createdAt: new Date('2026-12-15T09:30:00Z'),
  status: 'PENDING',
  paymentStatus: 'PENDING',
  subtotal: '100.00',
  discountTotal: '10.00',
  taxTotal: '18.00',
  shippingTotal: '0.00',
  grandTotal: '108.00',
  couponCode: 'SAVE10',
  customerNote: null,
  shippingMethodId: null,
  paymentMethodId: null,
  shippingAddress: {
    name: 'Ana',
    line1: 'Main 1',
    city: 'Prishtinë',
    country: 'XK',
  },
  items: [
    {
      name: 'Hoodie',
      sku: 'H1',
      quantity: 2,
      unitPrice: '50.00',
      totalPrice: '100.00',
    },
  ],
};

const invoice = {
  id: 'inv-1',
  orderId: ORDER_ID,
  sequence: 42,
  number: 'INV-000042',
  issuedAt: new Date('2026-12-15T09:30:05Z'),
  locale: 'sq',
  currency: 'EUR',
  seller: { name: 'Northwind', timezone: 'Europe/Belgrade' },
  buyer: { name: 'Ana Krasniqi', email: 'ana@x.test' },
};

/** Just enough Prisma for the customer strategy and the invoice service. */
const prisma = {
  customer: {
    findUnique: jest.fn(({ where }) =>
      Promise.resolve(
        [OWNER, OTHER].includes(where.id)
          ? {
              id: where.id,
              email: `${where.id}@x.test`,
              name: 'C',
              status: 'ACTIVE',
            }
          : null,
      ),
    ),
  },
  order: {
    findFirst: jest.fn(({ where }) =>
      Promise.resolve(
        where.id === ORDER_ID && where.customerId === OWNER
          ? { id: ORDER_ID }
          : null,
      ),
    ),
    findUniqueOrThrow: jest.fn().mockResolvedValue(order),
  },
  invoice: { findUnique: jest.fn().mockResolvedValue(invoice) },
};

describe('Store invoice download (e2e)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const token = (sub: string, typ = 'customer') =>
    jwt.sign({ sub, typ }, { secret: SECRET, expiresIn: 300 });

  beforeAll(async () => {
    process.env.JWT_CUSTOMER_ACCESS_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        PassportModule,
        JwtModule.register({}),
      ],
      controllers: [StoreInvoicesController, StoreInvoiceLinksController],
      providers: [
        CustomerJwtStrategy,
        InvoicesService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: StoreSettingsService,
          useValue: {
            methodNames: jest
              .fn()
              .mockResolvedValue({ shipping: new Map(), payment: new Map() }),
          },
        },
        {
          provide: LogoLoader,
          useValue: { load: jest.fn().mockResolvedValue(null) },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
    delete process.env.JWT_CUSTOMER_ACCESS_SECRET;
  });

  const download = (id: string, bearer?: string) => {
    const req = request(app.getHttpServer())
      .get(`/store/orders/${id}/invoice`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
    return bearer ? req.set('Authorization', `Bearer ${bearer}`) : req;
  };

  it('returns the PDF to the owner, as an attachment named after the invoice number', async () => {
    const res = await download(ORDER_ID, token(OWNER)).expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="invoice-INV-000042.pdf"',
    );
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('returns the same file every time', async () => {
    const a = await download(ORDER_ID, token(OWNER)).expect(200);
    const b = await download(ORDER_ID, token(OWNER)).expect(200);
    expect((a.body as Buffer).equals(b.body as Buffer)).toBe(true);
  });

  it("answers 404 for another customer's order, exactly like a missing order", async () => {
    const foreign = await download(ORDER_ID, token(OTHER)).expect(404);
    const missing = await download(MISSING_ID, token(OWNER)).expect(404);
    const strip = (body: Buffer) => {
      const { requestId: _ignored, ...rest } = JSON.parse(body.toString());
      return rest;
    };
    expect(strip(foreign.body)).toEqual(strip(missing.body));
  });

  it('answers 401 without a token, or with a token that is not a customer token', async () => {
    await download(ORDER_ID).expect(401);
    await download(ORDER_ID, 'not-a-jwt').expect(401);
    await download(ORDER_ID, token(OWNER, 'invoice-download')).expect(401);
  });

  it('issues a signed link that works without the Bearer header', async () => {
    await request(app.getHttpServer())
      .post(`/store/orders/${ORDER_ID}/invoice/link`)
      .expect(401);
    await request(app.getHttpServer())
      .post(`/store/orders/${ORDER_ID}/invoice/link`)
      .set('Authorization', `Bearer ${token(OTHER)}`)
      .expect(404);

    const link = await request(app.getHttpServer())
      .post(`/store/orders/${ORDER_ID}/invoice/link`)
      .set('Authorization', `Bearer ${token(OWNER)}`)
      .expect(200);
    expect(link.body).toEqual({
      url: expect.stringContaining('/store/invoices/download?token='),
      expiresAt: expect.any(String),
    });

    const path =
      new URL(link.body.url).pathname + new URL(link.body.url).search;
    const viaLink = await request(app.getHttpServer())
      .get(path)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const direct = await download(ORDER_ID, token(OWNER));
    expect((viaLink.body as Buffer).equals(direct.body as Buffer)).toBe(true);

    await request(app.getHttpServer())
      .get('/store/invoices/download?token=tampered')
      .expect(404);
    // An access token is not a download link.
    await request(app.getHttpServer())
      .get(`/store/invoices/download?token=${token(OWNER)}`)
      .expect(404);
  });
});
