import { ForbiddenException } from '@nestjs/common';
import { StaffAuthController } from './staff-auth.controller';

const session = (roleName: string) => ({
  user: { id: 'u1', roleName },
  tokens: { accessToken: 'a', refreshToken: 'r', accessTokenExpiresAt: '' },
});

const setup = (roleName: string) => {
  const auth = {
    login: jest.fn().mockResolvedValue(session(roleName)),
    refresh: jest.fn().mockResolvedValue(session(roleName)),
    logout: jest.fn().mockResolvedValue({ success: true }),
  };
  return { auth, controller: new StaffAuthController(auth as any) };
};

describe('StaffAuthController', () => {
  it.each(['Manager', 'Worker', 'Intern'])(
    'lets a %s sign in',
    async (role) => {
      const { controller, auth } = setup(role);
      await expect(
        controller.login({ email: 'a@b.c', password: 'x' }, '::1'),
      ).resolves.toMatchObject({ user: { roleName: role } });
      expect(auth.logout).not.toHaveBeenCalled();
    },
  );

  it('turns administrators away and revokes the session it opened', async () => {
    const { controller, auth } = setup('Administrator');
    await expect(
      controller.login({ email: 'a@b.c', password: 'x' }, '::1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(auth.logout).toHaveBeenCalledWith('r');
  });

  it('refuses to refresh an account that became an administrator', async () => {
    const { controller } = setup('Administrator');
    await expect(
      controller.refresh({ refreshToken: 'old' }, '::1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
