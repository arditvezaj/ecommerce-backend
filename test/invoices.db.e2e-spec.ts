/**
 * Concurrency checks against a real Postgres: invoice numbering and the email
 * outbox claim. Opt-in, because it needs a migrated database:
 *
 *   TEST_DATABASE_URL="postgresql://…/db?schema=invoice_test" \
 *     pnpm prisma migrate deploy   (with DATABASE_URL set to the same URL)
 *   TEST_DATABASE_URL=… pnpm test:e2e test/invoices.db.e2e-spec.ts
 *
 * Use a throwaway schema: the test deletes the rows it creates.
 */
import { JwtService } from '@nestjs/jwt';
import { PrismaClient } from '@prisma/client';
import { InvoicesService } from '../src/store/invoices/invoices.service';
import { OrderEmailService } from '../src/store/invoices/order-email.service';

const url = process.env.TEST_DATABASE_URL;
const maybe = url ? describe : describe.skip;

maybe('invoices against Postgres (e2e)', () => {
  // describe.skip still runs this body, so only pass a URL when there is one.
  const prisma = new PrismaClient(
    url ? { datasources: { db: { url } } } : undefined,
  );
  const config = { get: () => undefined };
  const invoices = new InvoicesService(
    prisma as any,
    {
      methodNames: () =>
        Promise.resolve({ shipping: new Map(), payment: new Map() }),
    } as any,
    { load: () => Promise.resolve(null) } as any,
    new JwtService({}),
    config as any,
  );
  const emails = new OrderEmailService(
    prisma as any,
    invoices,
    { configured: true, send: jest.fn() } as any,
    config as any,
  );
  const ORDERS = 30;
  let orderIds: string[] = [];
  let customerId: string;

  const clean = async () => {
    await prisma.emailJob.deleteMany({});
    await prisma.invoice.deleteMany({});
    // Left by the other database suites; they keep their order from being deleted.
    await prisma.refund.deleteMany({});
    await prisma.returnRequest.deleteMany({});
    await prisma.orderItem.deleteMany({});
    await prisma.order.deleteMany({});
    await prisma.customer.deleteMany({
      where: { email: 'db-e2e@example.test' },
    });
    await prisma.documentSequence.deleteMany({});
  };

  beforeAll(async () => {
    await clean();
    await prisma.appSettings.upsert({
      where: { singleton: true },
      // Set explicitly: the schema may already hold settings (e.g. seeded).
      update: { currency: 'EUR', defaultLocale: 'sq' },
      create: { singleton: true, currency: 'EUR', defaultLocale: 'sq' },
    });
    customerId = (
      await prisma.customer.create({
        data: { email: 'db-e2e@example.test', name: 'Db Test' },
      })
    ).id;
    orderIds = [];
    for (let i = 0; i < ORDERS; i++) {
      const order = await prisma.order.create({
        data: {
          number: `DBE2E-${i}`,
          customerId,
          subtotal: 10,
          grandTotal: 10,
          locale: i % 3 === 0 ? 'sr' : null,
          items: {
            create: {
              name: 'Item',
              sku: `S${i}`,
              quantity: 1,
              unitPrice: 10,
              totalPrice: 10,
            },
          },
        },
      });
      orderIds.push(order.id);
    }
  });

  afterAll(async () => {
    await clean();
    await prisma.$disconnect();
  });

  it('gives concurrent issues unique, gapless, sequential numbers, one per order', async () => {
    // Every order issued three times at once, all 90 calls in parallel.
    const calls = [...orderIds, ...orderIds, ...orderIds].map((id) =>
      invoices.issue(id),
    );
    const results = await Promise.all(calls);

    const rows = await prisma.invoice.findMany({
      orderBy: { sequence: 'asc' },
    });
    expect(rows).toHaveLength(ORDERS);
    expect(rows.map((r) => r.sequence)).toEqual(
      Array.from({ length: ORDERS }, (_, i) => i + 1),
    );
    expect(new Set(rows.map((r) => r.number)).size).toBe(ORDERS);
    // The counter advanced exactly once per invoice: losers gave theirs back.
    const counter = await prisma.documentSequence.findUniqueOrThrow({
      where: { name: 'invoice' },
    });
    expect(counter.value).toBe(ORDERS);
    // All three calls for an order saw the same invoice.
    for (const id of orderIds) {
      const numbers = new Set(
        results.filter((r) => r.orderId === id).map((r) => r.number),
      );
      expect(numbers.size).toBe(1);
    }
    // Language: the order's, else the store default.
    expect(rows.find((r) => r.orderId === orderIds[0])?.locale).toBe('sr');
    expect(rows.find((r) => r.orderId === orderIds[1])?.locale).toBe('sq');
  });

  it('keeps the number and date when the invoice is issued or rendered again', async () => {
    const before = await prisma.invoice.findUniqueOrThrow({
      where: { orderId: orderIds[5] },
    });
    const again = await invoices.issue(orderIds[5]);
    const rendered = await invoices.render(orderIds[5]);
    const rerendered = await invoices.render(orderIds[5]);
    expect(again.number).toBe(before.number);
    expect(again.issuedAt.toISOString()).toBe(before.issuedAt.toISOString());
    expect(rendered.filename).toBe(`invoice-${before.number}.pdf`);
    expect(rendered.pdf.equals(rerendered.pdf)).toBe(true);
  });

  it('claims each email job exactly once across parallel workers, and never a SENT one', async () => {
    await prisma.$transaction(async (tx) => {
      for (const id of orderIds) {
        await emails.enqueueOrderConfirmation(tx, id, 'db-e2e@example.test');
        await emails.enqueueOrderConfirmation(tx, id, 'db-e2e@example.test');
      }
    });
    expect(await prisma.emailJob.count()).toBe(ORDERS);

    const claimed: string[] = [];
    const worker = async () => {
      for (;;) {
        const job = await emails.claim();
        if (!job) return;
        claimed.push(job.id);
        await prisma.emailJob.update({
          where: { id: job.id },
          data: { status: 'SENT', lockedAt: null },
        });
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);

    expect(claimed).toHaveLength(ORDERS);
    expect(new Set(claimed).size).toBe(ORDERS);
    await expect(emails.claim()).resolves.toBeNull();
  });

  it('does not claim a job before its retry time (UTC-safe comparison)', async () => {
    // 30 minutes ahead: comparing against local now() on a server east of
    // UTC (e.g. Europe/Budapest) would wrongly treat this as due.
    await prisma.emailJob.updateMany({
      data: {
        status: 'PENDING',
        nextAttemptAt: new Date(Date.now() + 30 * 60_000),
      },
    });
    await expect(emails.claim()).resolves.toBeNull();
    await prisma.emailJob.updateMany({
      where: { orderId: orderIds[0] },
      data: { nextAttemptAt: new Date(Date.now() - 1000) },
    });
    await expect(emails.claim()).resolves.toMatchObject({
      orderId: orderIds[0],
      attempts: 2, // claimed once in the previous test
    });
  });
});
