import { decodePrivateKey, toAppConfig } from './configuration';
import { validateEnvironment } from './validation';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/patchguard',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
};

describe('configuration', () => {
  it('applies defaults and treats empty GitHub settings as missing', () => {
    const config = toAppConfig(validateEnvironment({ ...valid, GITHUB_APP_ID: '' }));
    expect(config).toMatchObject({ port: 4000, trustProxyHops: 0, github: { appId: undefined } });
  });

  it('needs a Gemini model as soon as there is a Gemini key', () => {
    const withKey = { ...valid, GEMINI_API_KEY: 'gemini-secret', GEMINI_MODEL: '' };
    expect(() => validateEnvironment(withKey)).toThrow(/GEMINI_MODEL must be set/);
    expect(() => validateEnvironment(withKey)).not.toThrow(/gemini-secret/);
    const config = toAppConfig(validateEnvironment({ ...withKey, GEMINI_MODEL: 'gemini-x' }));
    expect(config.gemini).toMatchObject({ apiKey: 'gemini-secret', model: 'gemini-x' });
    expect(toAppConfig(validateEnvironment({ ...valid, GEMINI_MODEL: '' })).gemini.model).toBeUndefined();
  });

  it('needs a sandbox token as soon as there is a sandbox address', () => {
    const withUrl = { ...valid, SANDBOX_URL: 'http://sandbox:4100/' };
    expect(() => validateEnvironment(withUrl)).toThrow(/SANDBOX_TOKEN/);
    expect(() => validateEnvironment({ ...withUrl, SANDBOX_TOKEN: 'short' })).toThrow(/at least 32/);
    const config = toAppConfig(validateEnvironment({ ...withUrl, SANDBOX_TOKEN: 's'.repeat(32) }));
    expect(config.sandbox.url).toBe('http://sandbox:4100');
    expect(toAppConfig(validateEnvironment({ ...valid, SANDBOX_URL: '', SANDBOX_TOKEN: '' })).sandbox.url).toBeUndefined();
  });

  it('names the broken settings without printing their values', () => {
    const run = () => validateEnvironment({ ...valid, JWT_SECRET: 'too-short', PORT: 'abc' });
    expect(run).toThrow(/JWT_SECRET must be at least 32 characters/);
    expect(run).toThrow(/PORT/);
    expect(run).not.toThrow(/too-short/);
  });

  it('reads a private key from PEM text, escaped PEM text or base64', () => {
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----';
    expect(decodePrivateKey(pem)).toBe(pem);
    expect(decodePrivateKey(pem.replace(/\n/g, '\\n'))).toBe(pem);
    expect(decodePrivateKey(Buffer.from(pem).toString('base64'))).toBe(pem);
    expect(decodePrivateKey(undefined)).toBeUndefined();
  });
});
