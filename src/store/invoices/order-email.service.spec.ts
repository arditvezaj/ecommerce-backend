import { Logger } from '@nestjs/common';
import { INVOICE_COPY } from './invoice-i18n';
import {
  ORDER_CONFIRMATION,
  OrderEmailService,
  RETRY_DELAYS_MS,
  retryDelay,
} from './order-email.service';

type Job = {
  id: string;
  orderId: string;
  kind: string;
  recipient: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  lastError?: string | null;
  messageId?: string | null;
};

/**
 * In-memory stand-in for the EmailJob table with the same semantics as the
 * SQL: claim takes one due PENDING job and flips it to SENDING (attempts+1),
 * finishing only applies while the job is still SENDING, and (orderId, kind)
 * is unique. The real SQL is exercised in test/invoices.db.e2e-spec.ts.
 */
const fakeDb = () => {
  const jobs: Job[] = [];
  let now = Date.now();
  const prisma = {
    $queryRaw: jest.fn(async () => {
      await Promise.resolve(); // yield, like a real query
      const job = jobs
        .filter(
          (j) => j.status === 'PENDING' && j.nextAttemptAt.getTime() <= now,
        )
        .sort(
          (a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime(),
        )[0];
      if (!job) return [];
      job.status = 'SENDING';
      job.attempts += 1;
      return [{ ...job }];
    }),
    emailJob: {
      updateMany: jest.fn(async ({ where, data }) => {
        await Promise.resolve(); // yield, like a real query
        const job = jobs.find(
          (j) => j.id === where.id && j.status === where.status,
        );
        if (!job) return { count: 0 };
        Object.assign(job, data);
        return { count: 1 };
      }),
    },
    order: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ number: 'ORD-1' }),
    },
  };
  const tx = {
    emailJob: {
      createMany: jest.fn(async ({ data, skipDuplicates }) => {
        await Promise.resolve(); // yield, like a real query
        let count = 0;
        for (const row of data) {
          const dup = jobs.some(
            (j) => j.orderId === row.orderId && j.kind === row.kind,
          );
          if (dup && !skipDuplicates) throw new Error('P2002');
          if (dup) continue;
          jobs.push({
            id: `job-${jobs.length + 1}`,
            status: 'PENDING',
            attempts: 0,
            maxAttempts: 6,
            nextAttemptAt: new Date(now),
            ...row,
          });
          count++;
        }
        return { count };
      }),
    },
  };
  return {
    jobs,
    prisma,
    tx,
    advance: (ms: number) => {
      now += ms;
      jest.setSystemTime(now);
    },
  };
};

const rendered = {
  invoice: { number: 'INV-000001', buyer: { name: 'Ana Krasniqi' } },
  document: {
    locale: 'sq',
    copy: INVOICE_COPY.sq,
    title: 'Faturë',
    number: 'INV-000001',
    seller: { name: 'Store', lines: [], email: null, logoUrl: null },
    meta: [],
    billTo: { heading: 'Klienti', lines: [] },
    shipTo: { heading: 'Adresa e dërgesës', lines: [] },
    columns: {
      item: 'Artikulli',
      sku: 'Kodi',
      quantity: 'Sasia',
      unitPrice: 'Çmimi',
      lineTotal: 'Vlera',
    },
    lines: [],
    totals: [],
    payment: [],
    note: null,
    statusMark: null,
    issuedAt: new Date(),
  },
  pdf: Buffer.from('%PDF-1.3 test'),
  filename: 'invoice-INV-000001.pdf',
};

const setup = (opts: { configured?: boolean } = {}) => {
  const db = fakeDb();
  const invoices = { render: jest.fn().mockResolvedValue(rendered) };
  const mail = {
    configured: opts.configured ?? true,
    send: jest.fn().mockResolvedValue({ messageId: '<id@test>' }),
  };
  const config = {
    get: jest.fn(
      (key: string) => ({ MAIL_FROM: 'AG Market <orders@ag-market.com>' })[key],
    ),
  };
  const make = () =>
    new OrderEmailService(
      db.prisma as any,
      invoices as any,
      mail as any,
      config as any,
    );
  return { ...db, invoices, mail, service: make(), make };
};

describe('OrderEmailService', () => {
  beforeAll(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterAll(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('sends the confirmation in the invoice language with the PDF attached, then marks it SENT', async () => {
    const { service, tx, jobs, mail, invoices } = setup();
    await service.enqueueOrderConfirmation(
      tx as any,
      'order-1',
      'ana@ag-market.com',
    );

    await expect(service.drain()).resolves.toBe(1);

    expect(invoices.render).toHaveBeenCalledWith('order-1');
    expect(mail.send).toHaveBeenCalledTimes(1);
    const message = mail.send.mock.calls[0][0];
    expect(message).toMatchObject({
      to: 'ana@ag-market.com',
      subject: 'Porosia juaj ORD-1 u pranua',
      messageId: '<order-confirmation.order-1@ag-market.com>',
      attachments: [
        {
          filename: 'invoice-INV-000001.pdf',
          content: rendered.pdf,
          contentType: 'application/pdf',
        },
      ],
    });
    expect(message.text).toContain('Përshëndetje Ana,');
    expect(message.html).toContain('<html lang="sq">');
    expect(jobs[0]).toMatchObject({
      status: 'SENT',
      attempts: 1,
      messageId: '<id@test>',
      lastError: null,
    });
  });

  describe('idempotency', () => {
    it('queues one job per order even when enqueued twice', async () => {
      const { service, tx, jobs } = setup();
      await service.enqueueOrderConfirmation(tx as any, 'order-1', 'a@x.test');
      await service.enqueueOrderConfirmation(tx as any, 'order-1', 'a@x.test');
      expect(jobs).toHaveLength(1);
      expect(tx.emailJob.createMany).toHaveBeenLastCalledWith({
        data: [
          {
            orderId: 'order-1',
            kind: ORDER_CONFIRMATION,
            recipient: 'a@x.test',
          },
        ],
        skipDuplicates: true,
      });
    });

    it('never sends a SENT job again', async () => {
      const { service, tx, mail } = setup();
      await service.enqueueOrderConfirmation(tx as any, 'order-1', 'a@x.test');
      await service.drain();
      await service.drain();
      await service.drain();
      expect(mail.send).toHaveBeenCalledTimes(1);
    });

    it('sends once when two workers drain at the same time', async () => {
      const { service, make, tx, mail } = setup();
      await service.enqueueOrderConfirmation(tx as any, 'order-1', 'a@x.test');
      await Promise.all([service.drain(), make().drain(), make().drain()]);
      expect(mail.send).toHaveBeenCalledTimes(1);
    });

    it('retries after a failure and still ends with exactly one delivered email', async () => {
      const { service, tx, mail, jobs, advance } = setup();
      mail.send
        .mockRejectedValueOnce(new Error('421 try again later'))
        .mockResolvedValue({ messageId: '<ok@test>' });
      await service.enqueueOrderConfirmation(tx as any, 'order-1', 'a@x.test');

      await service.drain();
      expect(jobs[0]).toMatchObject({
        status: 'PENDING',
        attempts: 1,
        lastError: '421 try again later',
      });
      // Not due yet: nothing happens.
      await service.drain();
      expect(mail.send).toHaveBeenCalledTimes(1);

      advance(RETRY_DELAYS_MS[0]);
      await service.drain();
      await service.drain();
      expect(jobs[0]).toMatchObject({ status: 'SENT', attempts: 2 });
      expect(mail.send).toHaveBeenCalledTimes(2);
      // Same Message-ID on the retry.
      expect(mail.send.mock.calls[0][0].messageId).toBe(
        mail.send.mock.calls[1][0].messageId,
      );
    });
  });

  it('gives up after maxAttempts and marks the job FAILED', async () => {
    const { service, tx, mail, jobs, advance } = setup();
    mail.send.mockRejectedValue(new Error('550 mailbox unavailable'));
    await service.enqueueOrderConfirmation(tx as any, 'order-1', 'a@x.test');
    for (let i = 0; i < 10; i++) {
      await service.drain();
      advance(RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
    }
    expect(mail.send).toHaveBeenCalledTimes(6);
    expect(jobs[0]).toMatchObject({
      status: 'FAILED',
      attempts: 6,
      lastError: '550 mailbox unavailable',
    });
  });

  it('retries when the invoice cannot be rendered', async () => {
    const { service, tx, invoices, mail, jobs } = setup();
    invoices.render.mockRejectedValueOnce(new Error('db down'));
    await service.enqueueOrderConfirmation(tx as any, 'order-1', 'a@x.test');
    await service.drain();
    expect(mail.send).not.toHaveBeenCalled();
    expect(jobs[0]).toMatchObject({ status: 'PENDING', lastError: 'db down' });
  });

  it('skips (without sending) when SMTP is not configured', async () => {
    const { service, tx, mail, jobs } = setup({ configured: false });
    await service.enqueueOrderConfirmation(tx as any, 'order-1', 'a@x.test');
    await service.drain();
    expect(mail.send).not.toHaveBeenCalled();
    expect(jobs[0].status).toBe('SKIPPED');
  });

  it('backs off progressively', () => {
    expect(retryDelay(1)).toBe(60_000);
    expect(retryDelay(2)).toBe(5 * 60_000);
    expect(retryDelay(99)).toBe(RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
  });

  it('kick() runs in the background and never throws', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw.mockRejectedValueOnce(new Error('connection lost'));
    expect(() => service.kick()).not.toThrow();
    await (service as any).draining;
  });
});
