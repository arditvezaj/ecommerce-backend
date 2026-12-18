import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { PermissionsService } from '../permissions/permissions.service';
import { UpdatePermissionOverridesDto } from './dto/user.dto';
import { UsersService } from './users.service';

const userRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'user-1',
  email: 'sam@ag-market.com',
  name: 'Sam',
  passwordHash: 'hash',
  status: 'ACTIVE',
  roleId: 'role-1',
  role: {
    id: 'role-1',
    name: 'Manager',
    permissions: { permissions: { manage: true }, products: ['view'] },
  },
  customPermissions: {},
  permissionOverrides: [],
  activityHistory: [
    {
      id: 'a-1',
      action: 'auth.login',
      metadata: {},
      createdAt: new Date('2026-06-29T12:00:00.000Z'),
    },
  ],
  ...overrides,
});

const setup = (row = userRow()) => {
  const tx = {
    userPermissionOverride: {
      deleteMany: jest.fn().mockResolvedValue({}),
      createMany: jest.fn().mockResolvedValue({}),
    },
    user: { findUniqueOrThrow: jest.fn().mockResolvedValue(row) },
  };
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(row),
      create: jest.fn().mockResolvedValue(row),
      update: jest.fn().mockResolvedValue(row),
    },
    role: { findUnique: jest.fn().mockResolvedValue({ id: 'role-1' }) },
    refreshToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    $transaction: jest.fn((callback: any) => callback(tx)),
  };
  const audit = { write: jest.fn().mockResolvedValue({}) };
  const service = new UsersService(
    prisma as any,
    audit as any,
    new PermissionsService(prisma as any),
  );
  return { service, prisma, tx };
};

describe('UsersService', () => {
  it('generates and returns a temporary password when none is supplied', async () => {
    const { service, prisma } = setup();

    const created = await service.create(
      { email: 'NEW@ag-market.com', name: 'New', status: 'active' },
      {},
    );

    expect(created.temporaryPassword).toEqual(expect.any(String));
    expect(created.temporaryPassword!.length).toBeGreaterThanOrEqual(16);
    const { passwordHash } = prisma.user.create.mock.calls[0][0].data;
    await expect(
      argon2.verify(passwordHash, created.temporaryPassword!),
    ).resolves.toBe(true);
    expect(created).not.toHaveProperty('passwordHash');
  });

  it('presents users in the dashboard shape', async () => {
    const { service } = setup(
      userRow({
        permissionOverrides: [
          { module: 'orders', action: 'export', effect: 'DENY' },
        ],
      }),
    );

    await expect(service.get('user-1')).resolves.toMatchObject({
      accountStatus: 'active',
      status: 'active',
      roleName: 'Manager',
      customPermissions: [
        { module: 'orders', action: 'export', effect: 'deny' },
      ],
      effectivePermissions: {
        products: { view: true },
        orders: { export: false },
      },
      activityHistory: [{ module: 'dashboard', happenedAt: expect.any(Date) }],
    });
  });

  it('accepts customPermissions as an alias for overrides', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    });
    const dto = await pipe.transform(
      {
        customPermissions: [
          { module: 'orders', action: 'export', effect: 'allow' },
        ],
      },
      { type: 'body', metatype: UpdatePermissionOverridesDto },
    );
    expect(dto.overrides).toEqual([
      expect.objectContaining({ module: 'orders', effect: 'allow' }),
    ]);

    const { service, tx } = setup();
    await service.updatePermissionOverrides('user-1', dto, {
      actorId: 'admin-1',
    });
    expect(tx.userPermissionOverride.createMany).toHaveBeenCalledWith({
      data: [
        {
          userId: 'user-1',
          module: 'orders',
          action: 'export',
          effect: 'ALLOW',
        },
      ],
    });
  });

  it('prevents users from locking themselves out', async () => {
    const { service } = setup();

    await expect(
      service.updateStatus(
        'user-1',
        { status: 'suspended' },
        {
          actorId: 'user-1',
        },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.updatePermissionOverrides(
        'user-1',
        {
          overrides: [
            { module: 'permissions', action: 'manage', effect: 'deny' },
          ],
        },
        { actorId: 'user-1' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('requires the current password to change the profile password', async () => {
    const row = userRow({ passwordHash: await argon2.hash('old-password') });
    const { service, prisma } = setup(row);

    await expect(
      service.updateProfile('user-1', { password: 'new-password' }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.updateProfile(
        'user-1',
        { password: 'new-password', currentPassword: 'wrong-password' },
        {},
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await service.updateProfile(
      'user-1',
      { password: 'new-password', currentPassword: 'old-password' },
      {},
    );
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
