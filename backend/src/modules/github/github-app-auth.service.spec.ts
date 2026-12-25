import { generateKeyPairSync } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { verify } from 'jsonwebtoken';
import type { AppConfig } from '../../config/configuration';
import { GithubAppAuthService } from './github-app-auth.service';
import type { GithubHttpService } from './github-http.service';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

describe('GithubAppAuthService', () => {
  const json = jest.fn();
  const create = (github: object = { appId: '42', privateKey }) =>
    new GithubAppAuthService({ github } as AppConfig, { json } as unknown as GithubHttpService);
  const tokenValidFor = (minutes: number, token: string) => ({
    token,
    expires_at: new Date(Date.now() + minutes * 60_000).toISOString(),
  });

  beforeEach(() => json.mockReset());

  it('signs a short-lived RS256 token as the app', () => {
    const claims = verify(create().createAppJwt(), publicKey, { algorithms: ['RS256'] });
    expect(claims).toMatchObject({ iss: '42' });
    const { iat = 0, exp = 0 } = claims as { iat?: number; exp?: number };
    expect(exp - iat).toBeLessThanOrEqual(600);
  });

  it('shares one request between parallel callers and then uses the cache', async () => {
    json.mockResolvedValue(tokenValidFor(60, 'first'));
    const auth = create();
    const tokens = await Promise.all([auth.getInstallationToken(1n), auth.getInstallationToken(1n)]);
    expect([...tokens, await auth.getInstallationToken(1n)]).toEqual(['first', 'first', 'first']);
    expect(json).toHaveBeenCalledTimes(1);
  });

  it('replaces a token that is about to expire', async () => {
    json.mockResolvedValueOnce(tokenValidFor(2, 'old')).mockResolvedValueOnce(tokenValidFor(60, 'new'));
    const auth = create();
    await auth.getInstallationToken(1n);
    await expect(auth.getInstallationToken(1n)).resolves.toBe('new');
  });

  it('does not cache a failure', async () => {
    json.mockRejectedValueOnce(new Error('502')).mockResolvedValueOnce(tokenValidFor(60, 'ok'));
    const auth = create();
    await expect(auth.getInstallationToken(1n)).rejects.toThrow('502');
    await expect(auth.getInstallationToken(1n)).resolves.toBe('ok');
  });

  it('explains when the app is not configured', () => {
    expect(() => create({}).createAppJwt()).toThrow(ServiceUnavailableException);
  });
});
