import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import type { AppConfig } from '../../config/configuration';
import type { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';

const user: User = {
  id: 'user-1',
  name: 'Ada',
  email: 'ada@example.com',
  passwordHash: null,
  role: 'USER',
  githubUserId: null,
  avatarUrl: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('AuthService', () => {
  const users = { create: jest.fn(), findByEmail: jest.fn(), findById: jest.fn() };
  const passwords = new PasswordService();
  const jwt = new JwtService({ secret: 'secret' });
  const config = { jwt: { secret: 'secret', expiresInSeconds: 60 } } as AppConfig;
  const auth = new AuthService(users as unknown as UsersService, passwords, jwt, config);

  beforeEach(() => jest.resetAllMocks());

  it('stores a hash instead of the password', async () => {
    users.create.mockResolvedValue(user);
    await auth.register({ name: 'Ada', email: user.email, password: 'correct horse' });
    const [{ passwordHash }] = users.create.mock.calls[0];
    expect(passwordHash).not.toContain('correct horse');
    await expect(passwords.verify(passwordHash, 'correct horse')).resolves.toBe(true);
  });

  it('issues a token for the API audience and leaves the hash out of the response', async () => {
    const passwordHash = await passwords.hash('correct horse');
    users.findByEmail.mockResolvedValue({ ...user, passwordHash });
    const session = await auth.login({ email: user.email, password: 'correct horse' });
    expect(jwt.decode(session.accessToken)).toMatchObject({ sub: 'user-1', aud: 'patchguard-api' });
    expect(session.user).not.toHaveProperty('passwordHash');
  });

  it.each([
    ['an unknown email', null],
    ['an account without a password', user],
  ])('rejects %s', async (_name, found) => {
    users.findByEmail.mockResolvedValue(found);
    await expect(auth.login({ email: user.email, password: 'no-such-account' })).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
