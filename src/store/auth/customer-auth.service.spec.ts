import {
  BadRequestException,
  ConflictException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { CustomerAuthService } from './customer-auth.service';

const TOKEN_ID = '11111111-1111-4111-8111-111111111111';
const NEW_TOKEN_ID = '22222222-2222-4222-8222-222222222222';

const setup = () => {
  const prisma: Record<string, any> = {
    customer: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    customerRefreshToken: {
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({ id: NEW_TOKEN_ID }),
    },
    customerAuthCode: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    order: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
  };
  prisma.$transaction = jest.fn((callback: any) => callback(prisma));
  const jwt = { signAsync: jest.fn().mockResolvedValue('access-token') };
  const config = { get: jest.fn().mockReturnValue(undefined) };
  const codes = {
    issue: jest.fn().mockResolvedValue({ sent: true }),
    issueInBackground: jest.fn(),
    consumeCode: jest.fn(),
    consumeToken: jest.fn(),
    findToken: jest.fn().mockResolvedValue(null),
  };
  return {
    prisma,
    jwt,
    codes,
    service: new CustomerAuthService(
      prisma as any,
      jwt as any,
      config as any,
      codes as any,
    ),
  };
};

const activeCustomer = {
  id: 'cust-1',
  email: 'c@ag-market.com',
  name: 'Cee',
  status: 'ACTIVE',
  passwordHash: 'x',
  createdAt: new Date(),
};

describe('CustomerAuthService', () => {
  it('refuses to register an email that already exists', async () => {
    const { service, prisma } = setup();
    prisma.customer.findUnique.mockResolvedValue({ id: 'existing' });
    await expect(
      service.register({
        name: 'A',
        email: 'C@AG-Market.com',
        password: 'password123',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.customer.findUnique).toHaveBeenCalledWith({
      where: { email: 'c@ag-market.com' },
      select: { id: true },
    });
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });

  it('registers a customer and mints customer-typed tokens', async () => {
    const { service, prisma, jwt } = setup();
    prisma.customer.findUnique.mockResolvedValue(null);
    prisma.customer.create.mockResolvedValue(activeCustomer);
    const result = await service.register({
      name: 'Cee',
      email: 'c@ag-market.com',
      password: 'password123',
    });
    expect(result.customer).not.toHaveProperty('passwordHash');
    expect(result.tokens.refreshToken.startsWith(`${NEW_TOKEN_ID}.`)).toBe(
      true,
    );
    expect(jwt.signAsync).toHaveBeenCalledWith(
      { sub: 'cust-1', typ: 'customer' },
      expect.any(Object),
    );
  });

  it('rotates a valid refresh token within its family', async () => {
    const { service, prisma } = setup();
    prisma.customerRefreshToken.findUnique.mockResolvedValue({
      id: TOKEN_ID,
      customerId: 'cust-1',
      familyId: 'family-1',
      tokenHash: await argon2.hash('secret'),
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    prisma.customer.findUnique.mockResolvedValue(activeCustomer);

    const result = await service.refresh(`${TOKEN_ID}.secret`);

    expect(prisma.customerRefreshToken.updateMany).toHaveBeenCalledWith({
      where: { id: TOKEN_ID, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(
      prisma.customerRefreshToken.create.mock.calls[0][0].data.familyId,
    ).toBe('family-1');
    expect(prisma.customerRefreshToken.update).toHaveBeenCalledWith({
      where: { id: TOKEN_ID },
      data: { replacedByTokenId: NEW_TOKEN_ID },
    });
    expect(result.tokens.accessToken).toBe('access-token');
  });

  it('revokes the whole family when a rotated token is reused', async () => {
    const { service, prisma } = setup();
    prisma.customerRefreshToken.findUnique.mockResolvedValue({
      id: TOKEN_ID,
      customerId: 'cust-1',
      familyId: 'family-1',
      tokenHash: await argon2.hash('secret'),
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(service.refresh(`${TOKEN_ID}.secret`)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.customerRefreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'family-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.customerRefreshToken.create).not.toHaveBeenCalled();
  });

  it('treats a lost rotation race as reuse', async () => {
    const { service, prisma } = setup();
    prisma.customerRefreshToken.findUnique.mockResolvedValue({
      id: TOKEN_ID,
      customerId: 'cust-1',
      familyId: 'family-1',
      tokenHash: await argon2.hash('secret'),
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    prisma.customerRefreshToken.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.refresh(`${TOKEN_ID}.secret`)).rejects.toThrow(
      'reuse',
    );
    expect(prisma.customerRefreshToken.create).not.toHaveBeenCalled();
  });

  it('rejects malformed and wrong-secret refresh tokens', async () => {
    const { service, prisma } = setup();
    await expect(service.refresh('garbage')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    prisma.customerRefreshToken.findUnique.mockResolvedValue({
      id: TOKEN_ID,
      tokenHash: await argon2.hash('secret'),
    });
    await expect(service.refresh(`${TOKEN_ID}.wrong`)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects login for accounts without a password', async () => {
    const { service, prisma } = setup();
    prisma.customer.findUnique.mockResolvedValue({
      ...activeCustomer,
      passwordHash: null,
    });
    await expect(
      service.login('c@ag-market.com', 'password123'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('sends a verification email on register and returns emailVerified: false', async () => {
    const { service, prisma, codes } = setup();
    prisma.customer.findUnique.mockResolvedValue(null);
    prisma.customer.create.mockResolvedValue({
      ...activeCustomer,
      emailVerifiedAt: null,
    });
    const result = await service.register({
      name: 'Cee',
      email: 'c@ag-market.com',
      password: 'password123',
    });
    expect(result.customer.emailVerified).toBe(false);
    expect(codes.issueInBackground).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'cust-1' }),
      'EMAIL_VERIFICATION',
    );
    // Unverified: guest orders stay unattached.
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('attaches guest orders on login only when the email is verified', async () => {
    const { service, prisma } = setup();
    const hash = await argon2.hash('password123');
    prisma.customer.findUnique.mockResolvedValue({
      ...activeCustomer,
      passwordHash: hash,
    });
    prisma.customer.update.mockResolvedValue({
      ...activeCustomer,
      emailVerifiedAt: null,
    });
    await service.login('c@ag-market.com', 'password123');
    expect(prisma.order.updateMany).not.toHaveBeenCalled();

    prisma.customer.update.mockResolvedValue({
      ...activeCustomer,
      emailVerifiedAt: new Date(),
    });
    await service.login('c@ag-market.com', 'password123');
    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { customerId: null, guestEmail: 'c@ag-market.com' },
      data: { customerId: 'cust-1' },
    });
  });

  describe('forgot password', () => {
    it('answers the same for unknown emails and sends nothing', async () => {
      const { service, prisma, codes } = setup();
      prisma.customer.findUnique.mockResolvedValue(null);
      await expect(service.forgotPassword('who@x.test')).resolves.toEqual({
        success: true,
      });
      expect(codes.issueInBackground).not.toHaveBeenCalled();
    });

    it('emails a code to an active account', async () => {
      const { service, prisma, codes } = setup();
      prisma.customer.findUnique.mockResolvedValue(activeCustomer);
      await expect(
        service.forgotPassword(' C@AG-market.com '),
      ).resolves.toEqual({
        success: true,
      });
      expect(prisma.customer.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'c@ag-market.com' } }),
      );
      expect(codes.issueInBackground).toHaveBeenCalledWith(
        activeCustomer,
        'PASSWORD_RESET',
      );
    });

    it('sends nothing to suspended accounts', async () => {
      const { service, prisma, codes } = setup();
      prisma.customer.findUnique.mockResolvedValue({
        ...activeCustomer,
        status: 'SUSPENDED',
      });
      await service.forgotPassword('c@ag-market.com');
      expect(codes.issueInBackground).not.toHaveBeenCalled();
    });
  });

  describe('reset password', () => {
    const record = { customerId: 'cust-1', email: 'c@ag-market.com' };

    it('resets with email + code, revokes every session and signs in', async () => {
      const { service, prisma, codes } = setup();
      prisma.customer.findUnique
        .mockResolvedValueOnce({ id: 'cust-1' })
        .mockResolvedValueOnce({ ...activeCustomer, emailVerifiedAt: null });
      codes.consumeCode.mockResolvedValue(record);
      prisma.customer.update.mockResolvedValue({
        ...activeCustomer,
        emailVerifiedAt: new Date(),
      });

      const result = await service.resetPassword({
        email: 'c@ag-market.com',
        code: '123456',
        newPassword: 'new-password-1',
      });

      expect(codes.consumeCode).toHaveBeenCalledWith(
        'cust-1',
        'PASSWORD_RESET',
        '123456',
      );
      expect(prisma.customerRefreshToken.updateMany).toHaveBeenCalledWith({
        where: { customerId: 'cust-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      const data = prisma.customer.update.mock.calls[0][0].data;
      expect(await argon2.verify(data.passwordHash, 'new-password-1')).toBe(
        true,
      );
      // A reset proves the customer owns the address.
      expect(data.emailVerifiedAt).toBeInstanceOf(Date);
      expect(prisma.order.updateMany).toHaveBeenCalled();
      expect(result.tokens.accessToken).toBe('access-token');
      expect(result.customer.emailVerified).toBe(true);
    });

    it('resets with the link token', async () => {
      const { service, prisma, codes } = setup();
      codes.consumeToken.mockResolvedValue(record);
      prisma.customer.findUnique.mockResolvedValue(activeCustomer);
      prisma.customer.update.mockResolvedValue(activeCustomer);
      await service.resetPassword({
        token: 'tok',
        newPassword: 'new-password-1',
      });
      expect(codes.consumeToken).toHaveBeenCalledWith('tok', 'PASSWORD_RESET');
    });

    it('fails an unknown email exactly like a wrong code', async () => {
      const { service, prisma, codes } = setup();
      prisma.customer.findUnique.mockResolvedValue(null);
      await expect(
        service.resetPassword({
          email: 'nobody@x.test',
          code: '123456',
          newPassword: 'new-password-1',
        }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ errorKey: 'auth.codeInvalid' }),
      });
      expect(codes.consumeCode).not.toHaveBeenCalled();
    });

    it('passes on a wrong, expired or reused code without changing anything', async () => {
      const { service, prisma, codes } = setup();
      prisma.customer.findUnique.mockResolvedValue({ id: 'cust-1' });
      codes.consumeCode.mockRejectedValue(
        new BadRequestException({ errorKey: 'auth.codeInvalid' }),
      );
      await expect(
        service.resetPassword({
          email: 'c@ag-market.com',
          code: '000000',
          newPassword: 'new-password-1',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.customer.update).not.toHaveBeenCalled();
      expect(prisma.customerRefreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('requires email + code or a token', async () => {
      const { service } = setup();
      await expect(
        service.resetPassword({
          code: '123456',
          newPassword: 'new-password-1',
        }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          errorKey: 'auth.codeOrTokenRequired',
        }),
      });
    });

    it('refuses when the account was deleted after the email went out', async () => {
      const { service, prisma, codes } = setup();
      codes.consumeToken.mockResolvedValue(record);
      prisma.customer.findUnique.mockResolvedValue({
        ...activeCustomer,
        email: 'deleted-cust-1@deleted.invalid',
        status: 'DEACTIVATED',
      });
      await expect(
        service.resetPassword({ token: 'tok', newPassword: 'new-password-1' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.customer.update).not.toHaveBeenCalled();
    });
  });

  describe('verify email', () => {
    it('verifies with the code of the signed-in customer and attaches guest orders', async () => {
      const { service, prisma, codes } = setup();
      prisma.customer.findUniqueOrThrow
        .mockResolvedValueOnce({ ...activeCustomer, emailVerifiedAt: null })
        .mockResolvedValueOnce({
          ...activeCustomer,
          emailVerifiedAt: new Date(),
        });
      codes.consumeCode.mockResolvedValue({
        customerId: 'cust-1',
        email: 'c@ag-market.com',
      });
      prisma.order.updateMany.mockResolvedValue({ count: 2 });

      const result = await service.verifyEmail(
        { code: '123456' },
        { id: 'cust-1' },
      );

      expect(prisma.customer.updateMany).toHaveBeenCalledWith({
        where: { id: 'cust-1', email: 'c@ag-market.com', status: 'ACTIVE' },
        data: { emailVerifiedAt: expect.any(Date) },
      });
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { customerId: null, guestEmail: 'c@ag-market.com' },
        data: { customerId: 'cust-1' },
      });
      expect(result.customer.emailVerified).toBe(true);
    });

    it('needs the Bearer token for the code', async () => {
      const { service } = setup();
      await expect(
        service.verifyEmail({ code: '123456' }, null),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('verifies with the link token without signing in', async () => {
      const { service, prisma, codes } = setup();
      codes.consumeToken.mockResolvedValue({
        customerId: 'cust-1',
        email: 'c@ag-market.com',
      });
      prisma.customer.findUniqueOrThrow.mockResolvedValue({
        ...activeCustomer,
        emailVerifiedAt: new Date(),
      });
      const result = await service.verifyEmail({ token: 'tok' });
      expect(codes.consumeToken).toHaveBeenCalledWith(
        'tok',
        'EMAIL_VERIFICATION',
      );
      expect(result.customer.emailVerified).toBe(true);
    });

    it('treats a second tap on a used link of a verified account as success', async () => {
      const { service, prisma, codes } = setup();
      codes.findToken.mockResolvedValue({
        purpose: 'EMAIL_VERIFICATION',
        usedAt: new Date(),
        customerId: 'cust-1',
        email: 'c@ag-market.com',
      });
      prisma.customer.findUnique.mockResolvedValue({
        ...activeCustomer,
        emailVerifiedAt: new Date(),
      });
      const result = await service.verifyEmail({ token: 'tok' });
      expect(result.customer.emailVerified).toBe(true);
      expect(codes.consumeToken).not.toHaveBeenCalled();
    });

    it('does not verify an address the account no longer has', async () => {
      const { service, prisma, codes } = setup();
      codes.consumeToken.mockResolvedValue({
        customerId: 'cust-1',
        email: 'old@ag-market.com',
      });
      prisma.customer.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.verifyEmail({ token: 'tok' })).rejects.toMatchObject(
        {
          response: expect.objectContaining({ errorKey: 'auth.linkInvalid' }),
        },
      );
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('resend verification', () => {
    it('does nothing for verified accounts', async () => {
      const { service, prisma, codes } = setup();
      prisma.customer.findUniqueOrThrow.mockResolvedValue({
        ...activeCustomer,
        emailVerifiedAt: new Date(),
      });
      await expect(service.resendVerification('cust-1')).resolves.toEqual({
        success: true,
        emailVerified: true,
      });
      expect(codes.issue).not.toHaveBeenCalled();
    });

    it('answers 429 when a code was sent moments ago', async () => {
      const { service, prisma, codes } = setup();
      prisma.customer.findUniqueOrThrow.mockResolvedValue({
        ...activeCustomer,
        emailVerifiedAt: null,
      });
      codes.issue.mockResolvedValue({ sent: false, retryAfterSeconds: 42 });
      const error = await service.resendVerification('cust-1').catch((e) => e);
      expect(error).toBeInstanceOf(HttpException);
      expect(error.getStatus()).toBe(429);
      expect(error.getResponse()).toMatchObject({
        errorKey: 'auth.resendTooSoon',
        message: expect.stringContaining('42'),
      });
    });
  });
});
