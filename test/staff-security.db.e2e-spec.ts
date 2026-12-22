/** Staff two-factor login, password reset, health and the stock digest. See db-app.ts. */
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { totpCode } from '../src/auth/totp';
import { describeWithDatabase, startApp } from './db-app';

const run = randomUUID().slice(0, 8);

describeWithDatabase('staff security against Postgres (e2e)', () => {
  jest.setTimeout(60_000);
  let started: Awaited<ReturnType<typeof startApp>>;
  const email = `staff-${run}@example.test`;
  let password = 'password123';
  const login = (twoFactorCode?: string, status?: number) =>
    started.call(
      'post',
      '/auth/login',
      { email, password, twoFactorCode },
      undefined,
      status,
    );

  beforeAll(async () => {
    started = await startApp();
    const role = await started.prisma.role.findFirst({
      where: { name: 'Manager' },
    });
    await started.prisma.user.create({
      data: {
        email,
        name: 'Staf Test',
        roleId: role.id,
        passwordHash: await argon2.hash(password),
      },
    });
  });
  afterAll(async () => {
    await started?.prisma.user.updateMany({
      where: { email },
      data: { status: 'SUSPENDED' },
    });
    await started?.close();
  });

  it('reports health with the database', async () => {
    await started.call('get', '/health/live');
    await started.call('get', '/health/ready');
  });

  it('asks for the second factor once it is on, and takes each code once', async () => {
    const token = (await login()).tokens.accessToken;
    const setup = await started.call('post', '/auth/2fa/setup', {}, token);
    const step = Math.floor(Date.now() / 30_000);
    const enabled = await started.call(
      'post',
      '/auth/2fa/enable',
      { code: totpCode(setup.secret, step) },
      token,
    );
    expect(enabled.recoveryCodes.length).toBeGreaterThan(5);
    expect((await login(undefined, 401)).errorKey).toBe(
      'auth.twoFactorRequired',
    );
    expect((await login('000000', 401)).errorKey).toBe('auth.twoFactorInvalid');
    // The code that turned it on is used up; the next one works.
    await login(totpCode(setup.secret, step), 401);
    await login(enabled.recoveryCodes[0]);
    await login(enabled.recoveryCodes[0], 401);
    const row = await started.prisma.user.findUnique({ where: { email } });
    expect(row.totpSecret).not.toContain(setup.secret);
    await started.prisma.user.update({
      where: { email },
      data: { totpEnabledAt: null, totpSecret: null },
    });
  });

  it('resets the password by email, once, and ends all sessions', async () => {
    const { tokens } = await login();
    await started.call('post', '/auth/forgot-password', { email });
    await started.call('post', '/auth/forgot-password', {
      email: 'nobody@example.test',
    });
    const sent = () => started.mails.filter((mail) => mail.to === email);
    for (let i = 0; i < 40 && !sent().length; i += 1)
      await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent()).toHaveLength(1);
    const token = decodeURIComponent(
      /reset-password\?token=([\w%-]+)/.exec(JSON.stringify(sent()[0]))![1],
    );
    password = 'new-password-456';
    await started.call('post', '/auth/reset-password', { token, password });
    await started.call(
      'post',
      '/auth/reset-password',
      { token, password: 'another-password-7' },
      undefined,
      400,
    );
    await started.call(
      'post',
      '/auth/refresh',
      { refreshToken: tokens.refreshToken },
      undefined,
      401,
    );
    await login();
  });

  it('keeps staff without the permission out of the new screens', async () => {
    const intern = (
      await started.call('post', '/auth/login', {
        email: 'intern@ag-market.com',
        password: 'password123',
      })
    ).tokens.accessToken;
    for (const [path, body] of [
      ['/gift-cards', { amount: 10 }],
      ['/pages', { slug: 'x', title: 'x', body: 'x' }],
      ['/suppliers', { name: 'x' }],
    ] as const)
      await started.call('post', path, body, intern, 403);
    for (const path of ['/reports/profit', '/gift-cards', '/returns']) {
      const res = await request(started.app.getHttpServer()).get(path);
      expect(res.status).toBe(401);
    }
  });

  it('sends the low stock digest once a day', async () => {
    const digest = started.get(
      'inventory/low-stock-digest.service',
      'LowStockDigestService',
    );
    await started.prisma.appSettings.update({
      where: { singleton: true },
      data: { lowStockDigestEnabled: true, lowStockDigestSentAt: null },
    });
    const at = (hour: string) => new Date(`2026-12-22T${hour}:00:00Z`);
    expect(await digest.run(at('03'))).toBe(0);
    expect(await digest.run(at('10'))).toBeGreaterThan(0);
    expect(await digest.run(at('11'))).toBe(0);
  });
});
