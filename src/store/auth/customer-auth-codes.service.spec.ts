import { BadRequestException } from '@nestjs/common';
import {
  CustomerAuthCodesService,
  MAX_CODE_ATTEMPTS,
  RESET_TTL_MINUTES,
  sha256,
} from './customer-auth-codes.service';

type Row = {
  id: string;
  customerId: string;
  purpose: string;
  email: string;
  codeHash: string;
  tokenHash: string;
  attempts: number;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

/** Just enough of Prisma's customerAuthCode for the where-clauses the service uses. */
const fakePrisma = () => {
  const rows: Row[] = [];
  const matches = (row: Row, where: Record<string, any>) =>
    Object.entries(where).every(([key, condition]) => {
      const value = (row as any)[key];
      if (condition === null) return value === null;
      if (
        condition &&
        typeof condition === 'object' &&
        !(condition instanceof Date)
      ) {
        if ('gt' in condition) return value > condition.gt;
        if ('lt' in condition) return value < condition.lt;
      }
      return value === condition;
    });
  const customerAuthCode = {
    findFirst: jest.fn(({ where }: any) =>
      Promise.resolve(
        [...rows]
          .filter((row) => matches(row, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ??
          null,
      ),
    ),
    findUnique: jest.fn(({ where }: any) =>
      Promise.resolve(
        rows.find((row) => row.tokenHash === where.tokenHash) ?? null,
      ),
    ),
    create: jest.fn(({ data }: any) => {
      const row: Row = {
        attempts: 0,
        usedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        ...data,
      };
      rows.push(row);
      return Promise.resolve(row);
    }),
    updateMany: jest.fn(({ where, data }: any) => {
      const hit = rows.filter((row) => matches(row, where));
      for (const row of hit) {
        for (const [key, value] of Object.entries(data)) {
          (row as any)[key] =
            value && typeof value === 'object' && 'increment' in (value as any)
              ? (row as any)[key] + (value as any).increment
              : value;
        }
      }
      return Promise.resolve({ count: hit.length });
    }),
  };
  return {
    rows,
    prisma: {
      customerAuthCode,
      appSettings: {
        findUnique: jest.fn().mockResolvedValue({
          storeName: 'AG Market',
          defaultLocale: 'sq',
        }),
      },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    },
  };
};

const customer = {
  id: 'cust-1',
  email: 'c@ag-market.com',
  name: 'Liridona Krasniqi',
};

const setup = (env: Record<string, string> = {}) => {
  const { rows, prisma } = fakePrisma();
  const mail = {
    configured: true,
    send: jest.fn().mockResolvedValue({ messageId: 'm1' }),
  };
  const config = { get: (key: string) => env[key] };
  const service = new CustomerAuthCodesService(
    prisma as any,
    mail as any,
    config as any,
  );
  /** The code and token from the last email sent. */
  const lastSecret = () => {
    const { text } = mail.send.mock.calls.at(-1)[0];
    return {
      code: /^\s+(\d{6})$/m.exec(text)![1],
      token: decodeURIComponent(/token=([^\s]+)/.exec(text)![1]),
    };
  };
  return { service, rows, mail, lastSecret };
};

describe('CustomerAuthCodesService', () => {
  it('emails a 6-digit code and a deep link, and stores only hashes', async () => {
    const { service, rows, mail, lastSecret } = setup();
    await expect(service.issue(customer, 'PASSWORD_RESET')).resolves.toEqual({
      sent: true,
    });
    const { code, token } = lastSecret();
    expect(code).toMatch(/^\d{6}$/);
    expect(mail.send.mock.calls[0][0].text).toContain(
      `agmarket://reset-password?token=`,
    );
    expect(mail.send.mock.calls[0][0].to).toBe('c@ag-market.com');
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain(token);
    expect(rows[0].codeHash).not.toContain(code);
    expect(rows[0].tokenHash).toBe(sha256(token));
    const ttl = rows[0].expiresAt.getTime() - rows[0].createdAt.getTime();
    expect(Math.round(ttl / 60_000)).toBe(RESET_TTL_MINUTES);
  });

  it('builds the link from APP_DEEP_LINK_BASE', () => {
    const { service } = setup({
      APP_DEEP_LINK_BASE: 'https://ag-market.com/app',
    });
    expect(service.deepLink('EMAIL_VERIFICATION', 'a b')).toBe(
      'https://ag-market.com/app/verify-email?token=a%20b',
    );
  });

  it('writes the email in the store language outside a request', async () => {
    const { service, mail } = setup();
    await service.issue(customer, 'EMAIL_VERIFICATION');
    const { subject, html } = mail.send.mock.calls[0][0];
    expect(subject).toBe('Konfirmoni email-in tuaj për AG Market');
    expect(html).toContain('lang="sq"');
    expect(html).toContain('Përshëndetje Liridona,');
  });

  it('refuses a new code within the cooldown', async () => {
    const { service, mail } = setup();
    await service.issue(customer, 'PASSWORD_RESET');
    const again = await service.issue(customer, 'PASSWORD_RESET');
    expect(again).toMatchObject({ sent: false });
    expect(mail.send).toHaveBeenCalledTimes(1);
  });

  it('accepts the right code exactly once', async () => {
    const { service, lastSecret } = setup();
    await service.issue(customer, 'PASSWORD_RESET');
    const { code } = lastSecret();
    await expect(
      service.consumeCode('cust-1', 'PASSWORD_RESET', code),
    ).resolves.toMatchObject({
      customerId: 'cust-1',
      email: 'c@ag-market.com',
    });
    await expect(
      service.consumeCode('cust-1', 'PASSWORD_RESET', code),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('locks the code after too many wrong guesses, but the link still works', async () => {
    const { service, rows, lastSecret } = setup();
    await service.issue(customer, 'PASSWORD_RESET');
    const { code, token } = lastSecret();
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
      await expect(
        service.consumeCode('cust-1', 'PASSWORD_RESET', wrong),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ errorKey: 'auth.codeInvalid' }),
      });
    }
    expect(rows[0].attempts).toBe(MAX_CODE_ATTEMPTS);
    await expect(
      service.consumeCode('cust-1', 'PASSWORD_RESET', code),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.consumeToken(token, 'PASSWORD_RESET'),
    ).resolves.toMatchObject({ customerId: 'cust-1' });
  });

  it('rejects an expired code and link', async () => {
    const { service, rows, lastSecret } = setup();
    await service.issue(customer, 'PASSWORD_RESET');
    const { code, token } = lastSecret();
    rows[0].expiresAt = new Date(Date.now() - 1000);
    await expect(
      service.consumeCode('cust-1', 'PASSWORD_RESET', code),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.consumeToken(token, 'PASSWORD_RESET'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ errorKey: 'auth.linkInvalid' }),
    });
  });

  it('invalidates the older code when a new one is requested', async () => {
    const { service, rows, lastSecret } = setup();
    await service.issue(customer, 'PASSWORD_RESET');
    const first = lastSecret();
    // Past the cooldown.
    rows[0].createdAt = new Date(Date.now() - 5 * 60_000);
    await service.issue(customer, 'PASSWORD_RESET');
    const second = lastSecret();
    expect(rows[0].revokedAt).toBeInstanceOf(Date);
    await expect(
      service.consumeToken(first.token, 'PASSWORD_RESET'),
    ).rejects.toBeInstanceOf(BadRequestException);
    if (first.code !== second.code) {
      await expect(
        service.consumeCode('cust-1', 'PASSWORD_RESET', first.code),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(
      service.consumeCode('cust-1', 'PASSWORD_RESET', second.code),
    ).resolves.toBeDefined();
  });

  it('accepts a link token once, and only for its purpose', async () => {
    const { service, lastSecret } = setup();
    await service.issue(customer, 'EMAIL_VERIFICATION');
    const { token } = lastSecret();
    await expect(
      service.consumeToken(token, 'PASSWORD_RESET'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.consumeToken(token, 'EMAIL_VERIFICATION'),
    ).resolves.toBeDefined();
    await expect(
      service.consumeToken(token, 'EMAIL_VERIFICATION'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.consumeToken('made-up-token', 'EMAIL_VERIFICATION'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects malformed codes without counting an attempt', async () => {
    const { service, rows } = setup();
    await service.issue(customer, 'PASSWORD_RESET');
    await expect(
      service.consumeCode('cust-1', 'PASSWORD_RESET', '12ab'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(rows[0].attempts).toBe(0);
  });

  it('does not fail when SMTP is not configured', async () => {
    const { service, mail, rows } = setup();
    mail.configured = false;
    await expect(service.issue(customer, 'PASSWORD_RESET')).resolves.toEqual({
      sent: true,
    });
    expect(mail.send).not.toHaveBeenCalled();
    expect(rows).toHaveLength(1);
  });
});
