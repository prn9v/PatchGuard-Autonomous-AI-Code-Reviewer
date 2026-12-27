import { randomUUID } from 'node:crypto';
import { sign, type SignOptions } from 'jsonwebtoken';
import { ACCESS_TOKEN_AUDIENCE } from '../src/shared/constants/auth';
import { addRepository, addReview } from './support/analytics-data';
import { type Session, TestApp } from './support/test-app';

const PUBLIC = [
  'POST /api/auth/register',
  'POST /api/auth/login',
  'POST /api/auth/logout',
  // Checked by its signature instead.
  'POST /api/webhooks/github',
  'GET /api/health',
  'GET /api/health/live',
];
const ADMIN_ONLY = [
  'GET /api/users',
  'GET /api/webhooks/events',
  'POST /api/webhooks/events/{id}/retry',
  'POST /api/evaluations/run',
  'POST /api/evaluations/{id}/cancel',
  'GET /api/analytics/system',
];

/** Like a real token, except for what the test changes. */
const forge = (claims: object, secret = process.env.JWT_SECRET!, options: SignOptions = {}) =>
  sign(claims, secret, { audience: ACCESS_TOKEN_AUDIENCE, expiresIn: 60, ...options });

/** Rules that hold for every route, so that a new one cannot forget them. */
describe('Security (integration)', () => {
  let t: TestApp;
  let user: Session;
  let routes: { name: string; method: 'get' | 'post' | 'patch' | 'delete'; path: string }[];

  beforeAll(async () => {
    t = await TestApp.create();
    const { body } = await t.http().get('/api/docs-json').expect(200);
    routes = Object.entries(body.paths as Record<string, object>).flatMap(([path, methods]) =>
      Object.keys(methods).map((method) => ({
        name: `${method.toUpperCase()} ${path}`,
        method: method as 'get',
        path: path.replaceAll(/\{\w+\}/g, randomUUID()),
      })),
    );
  });
  beforeEach(async () => {
    await t.reset();
    user = await t.createUser();
  });
  afterAll(() => t.close());

  it('asks for a session on every route that is not public on purpose', async () => {
    const open: string[] = [];
    for (const { name, method, path } of routes) if ((await t.http()[method](path)).status !== 401) open.push(name);
    // The webhook answers 401 too, because the signature is missing.
    expect(open.sort()).toEqual(PUBLIC.filter((name) => !name.includes('webhooks')).sort());
  });

  it('refuses admin routes to members', async () => {
    const refused: string[] = [];
    for (const { name, method, path } of routes) {
      if (PUBLIC.includes(name)) continue;
      if ((await t.http()[method](path).auth(user.token, { type: 'bearer' })).status === 403) refused.push(name);
    }
    expect(refused.sort()).toEqual([...ADMIN_ONLY].sort());
  });

  it.each([
    ['another secret', () => forge({ sub: user.id }, 'x'.repeat(40))],
    ['no signature', () => forge({ sub: user.id }, '', { algorithm: 'none' })],
    ['an expired session', () => forge({ sub: user.id }, undefined, { expiresIn: -1 })],
    ['a user that does not exist', () => forge({ sub: randomUUID() })],
    ['another purpose', () => forge({ sub: user.id }, undefined, { audience: 'github-connection' })],
  ])('refuses a token with %s', async (_, token) => {
    await t.http().get('/api/auth/me').auth(token(), { type: 'bearer' }).expect(401);
  });

  it('does not take the role from the token', async () => {
    const token = forge({ sub: user.id, role: 'ADMIN' });
    await t.http().get('/api/auth/me').auth(token, { type: 'bearer' }).expect(200);
    await t.http().get('/api/users').auth(token, { type: 'bearer' }).expect(403);
  });

  it('lets only the dashboard read answers in a browser', async () => {
    const allowed = async (origin: string) => (await t.http().get('/api/health').set('Origin', origin)).headers['access-control-allow-origin'];
    expect(await allowed('http://localhost:3000')).toBe('http://localhost:3000');
    expect(await allowed('https://evil.example')).not.toBe('https://evil.example');
  });

  it('treats SQL in parameters as text', async () => {
    const repository = await addRepository(t.prisma, 'acme/api', [user.id]);
    await addReview(t.prisma, repository.id, { startedAt: new Date() });
    const attack = "' OR 1=1; DROP TABLE \"Finding\"; --";
    const { body } = await t.get(`/api/repositories?search=${encodeURIComponent(attack)}`, user).expect(200);
    expect(body.data).toEqual([]);
    for (const path of ['overview', 'latency', 'token-usage', 'false-positives', 'review-history']) {
      await t.get(`/api/analytics/${path}?repositoryId=${encodeURIComponent(attack)}`, user).expect(400);
      await t.get(`/api/analytics/${path}?from=${encodeURIComponent(attack)}`, user).expect(400);
    }
    expect(await t.prisma.finding.count()).toBe(0);
  });

  it('sends safe headers and no stack traces', async () => {
    const response = await t.http().get('/api/does-not-exist').expect(404);
    expect(response.headers).toMatchObject({ 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN' });
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toMatch(/\.ts|node_modules|at /);
  });
});
