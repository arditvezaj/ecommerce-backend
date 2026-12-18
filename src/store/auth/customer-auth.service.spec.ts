import { ConflictException, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { CustomerAuthService } from './customer-auth.service';

const TOKEN_ID = '11111111-1111-4111-8111-111111111111';
const NEW_TOKEN_ID = '22222222-2222-4222-8222-222222222222';

const setup = () => {
  const prisma = {
    customer: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    customerRefreshToken: {
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({ id: NEW_TOKEN_ID }),
    },
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('access-token') };
  const config = { get: jest.fn().mockReturnValue(undefined) };
  return {
    prisma,
    jwt,
    service: new CustomerAuthService(prisma as any, jwt as any, config as any),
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
});
