import { UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  it('blocks suspended accounts during login', async () => {
    const passwordHash = await argon2.hash('password123');
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          email: 'worker@ag-market.com',
          passwordHash,
          status: 'SUSPENDED',
          role: { name: 'Worker' },
          activityHistory: [],
        }),
      },
    };
    const service = new AuthService(
      prisma as any,
      {} as any,
      { get: jest.fn() } as any,
      {} as any,
    );

    await expect(
      service.login('worker@ag-market.com', 'password123'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
