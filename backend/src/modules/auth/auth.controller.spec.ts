import type { Response } from 'express';
import type { AppConfig } from '../../config/configuration';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';

describe('AuthController', () => {
  const session = { accessToken: 'jwt', expiresIn: 60, user: {} };
  const auth = { login: jest.fn().mockResolvedValue(session) };
  const response = { cookie: jest.fn(), clearCookie: jest.fn() };
  const controller = (frontendUrl: string) =>
    new AuthController(auth as unknown as AuthService, { frontendUrl } as AppConfig);

  it.each([
    ['https://patchguard.example', true],
    ['http://localhost:3000', false],
  ])('sets an httpOnly cookie for %s (secure: %s)', async (url, secure) => {
    const credentials = { email: 'a@b.co', password: 'x' };
    await controller(url).login(credentials, response as unknown as Response);
    expect(response.cookie).toHaveBeenLastCalledWith(
      'patchguard_token',
      'jwt',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', secure, maxAge: 60_000 }),
    );
  });

  it('clears the cookie on sign-out', () => {
    controller('http://localhost:3000').logout(response as unknown as Response);
    expect(response.clearCookie).toHaveBeenCalledWith('patchguard_token', expect.any(Object));
  });
});
