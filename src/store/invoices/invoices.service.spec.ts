import { NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { formatInvoiceNumber, InvoicesService } from './invoices.service';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

const settings = {
  storeName: 'AG Market',
  storeAddress: 'Main 1\nPrishtinë',
  taxNumber: '811234567',
  supportEmail: 'help@ag-market.com',
  storeLogoUrl: null,
  timezone: 'Europe/Belgrade',
  currency: 'EUR',
  defaultLocale: 'sq',
};

const setup = () => {
  const tx = {
    order: {
      findUnique: jest.fn().mockResolvedValue({
        id: ORDER_ID,
        locale: 'sr',
        shippingAddress: { name: 'Ship Name' },
        customer: { name: 'Đorđe Petrović', email: 'dj@x.test' },
      }),
    },
    appSettings: { findUnique: jest.fn().mockResolvedValue(settings) },
    $queryRaw: jest.fn().mockResolvedValue([{ value: 7 }]),
    invoice: {
      create: jest.fn(({ data }) => Promise.resolve({ id: 'inv-1', ...data })),
    },
  };
  const prisma = {
    invoice: { findUnique: jest.fn().mockResolvedValue(null) },
    order: { findFirst: jest.fn() },
    $transaction: jest.fn((callback: any) => callback(tx)),
  };
  const config = {
    get: jest.fn(
      (key: string) =>
        ({
          JWT_CUSTOMER_ACCESS_SECRET: 'test-secret',
          PUBLIC_BASE_URL: 'https://api.ag-market.com/',
        })[key],
    ),
  };
  const jwt = new JwtService({});
  const service = new InvoicesService(
    prisma as any,
    {} as any,
    { load: jest.fn() } as any,
    jwt,
    config as any,
  );
  return { service, prisma, tx, jwt };
};

describe('InvoicesService', () => {
  describe('issue', () => {
    it('returns the existing invoice without taking a new number', async () => {
      const { service, prisma, tx } = setup();
      const existing = { number: 'INV-000003', orderId: ORDER_ID };
      prisma.invoice.findUnique.mockResolvedValue(existing);
      await expect(service.issue(ORDER_ID)).resolves.toBe(existing);
      expect(tx.$queryRaw).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('assigns the next sequence number and freezes language, currency, seller and buyer', async () => {
      const { service, tx } = setup();
      const invoice = await service.issue(ORDER_ID);
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(invoice).toMatchObject({
        orderId: ORDER_ID,
        sequence: 7,
        number: 'INV-000007',
        locale: 'sr',
        currency: 'EUR',
        seller: {
          name: 'AG Market',
          address: 'Main 1\nPrishtinë',
          taxNumber: '811234567',
          email: 'help@ag-market.com',
          timezone: 'Europe/Belgrade',
        },
        buyer: { name: 'Đorđe Petrović', email: 'dj@x.test' },
      });
      expect(invoice.issuedAt).toBeInstanceOf(Date);
    });

    it('falls back to the store default language', async () => {
      const { service, tx } = setup();
      tx.order.findUnique.mockResolvedValue({
        id: ORDER_ID,
        locale: null,
        shippingAddress: {},
        customer: { name: 'A', email: 'a@x.test' },
      });
      await expect(service.issue(ORDER_ID)).resolves.toMatchObject({
        locale: 'sq',
      });
    });

    it('returns the winner when a concurrent call issued the invoice first', async () => {
      const { service, prisma, tx } = setup();
      const winner = { number: 'INV-000006', orderId: ORDER_ID };
      tx.invoice.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('dup', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      prisma.invoice.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winner);
      await expect(service.issue(ORDER_ID)).resolves.toBe(winner);
    });

    it('formats numbers with a zero-padded sequence', () => {
      expect(formatInvoiceNumber(1)).toBe('INV-000001');
      expect(formatInvoiceNumber(1234567)).toBe('INV-1234567');
      expect(formatInvoiceNumber(42, '2026-')).toBe('2026-000042');
    });
  });

  describe('ownership', () => {
    it("treats another customer's order as not found and renders nothing", async () => {
      const { service, prisma } = setup();
      prisma.order.findFirst.mockResolvedValue(null);
      const render = jest.spyOn(service, 'render');
      await expect(
        service.renderForCustomer(OTHER, ORDER_ID),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.order.findFirst).toHaveBeenCalledWith({
        where: { id: ORDER_ID, customerId: OTHER },
        select: { id: true },
      });
      expect(render).not.toHaveBeenCalled();
      await expect(service.signedLink(OTHER, ORDER_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('signed links', () => {
    it('round-trips to the owner and expires after 5 minutes', async () => {
      const { service, prisma } = setup();
      prisma.order.findFirst.mockResolvedValue({ id: ORDER_ID });
      const link = await service.signedLink(OWNER, ORDER_ID);
      expect(link.url).toMatch(
        /^https:\/\/api\.ag-market\.com\/store\/invoices\/download\?token=/,
      );
      const ttl = new Date(link.expiresAt).getTime() - Date.now();
      expect(ttl).toBeGreaterThan(290_000);
      expect(ttl).toBeLessThanOrEqual(300_000);

      const render = jest
        .spyOn(service, 'renderForCustomer')
        .mockResolvedValue({} as any);
      const token = decodeURIComponent(link.url.split('token=')[1]);
      await service.renderFromToken(token);
      expect(render).toHaveBeenCalledWith(OWNER, ORDER_ID);
    });

    it('rejects tampered, expired and non-link tokens with 404', async () => {
      const { service, jwt } = setup();
      const sign = (payload: object, expiresIn = 300) =>
        jwt.signAsync(payload, { secret: 'test-secret', expiresIn });
      // A customer access token is not an invoice link.
      const access = await sign({ sub: OWNER, typ: 'customer' });
      const expired = await sign(
        { sub: ORDER_ID, cid: OWNER, typ: 'invoice-download' },
        -10,
      );
      const foreign = await jwt.signAsync(
        { sub: ORDER_ID, cid: OWNER, typ: 'invoice-download' },
        { secret: 'other-secret' },
      );
      for (const token of [access, expired, foreign, 'garbage', undefined]) {
        await expect(service.renderFromToken(token)).rejects.toBeInstanceOf(
          NotFoundException,
        );
      }
    });
  });

  describe('renderIssued (staff download)', () => {
    const withOrderLookup = (
      prisma: ReturnType<typeof setup>['prisma'],
      order: { id: string } | null,
    ) => {
      const findUnique = jest.fn().mockResolvedValue(order);
      (prisma.order as Record<string, jest.Mock>).findUnique = findUnique;
      return findUnique;
    };

    it('renders the invoice the order already has', async () => {
      const { service, prisma } = setup();
      prisma.invoice.findUnique.mockResolvedValue({ id: 'inv-1' });
      const rendered = { filename: 'invoice-INV-000003.pdf' } as any;
      const render = jest.spyOn(service, 'render').mockResolvedValue(rendered);
      await expect(service.renderIssued(ORDER_ID)).resolves.toBe(rendered);
      expect(render).toHaveBeenCalledWith(ORDER_ID);
    });

    it('never issues a new invoice: an order without one is a 404', async () => {
      const { service, prisma, tx } = setup();
      withOrderLookup(prisma, { id: ORDER_ID });
      const render = jest.spyOn(service, 'render');
      await expect(service.renderIssued(ORDER_ID)).rejects.toThrow(
        'No invoice was issued for this order.',
      );
      expect(render).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.$queryRaw).not.toHaveBeenCalled();
    });

    it('reports a missing order as order-not-found', async () => {
      const { service, prisma } = setup();
      withOrderLookup(prisma, null);
      await expect(service.renderIssued(ORDER_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(service.renderIssued(ORDER_ID)).rejects.not.toThrow(
        'No invoice was issued for this order.',
      );
    });
  });
});
