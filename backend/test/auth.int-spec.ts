import { TestApp } from './support/test-app';

describe('Authentication (integration)', () => {
  let t: TestApp;
  const account = { name: 'Ada', email: 'Ada@Example.com', password: 'correct horse battery' };
  const credentials = { email: account.email, password: account.password };

  beforeAll(async () => {
    t = await TestApp.create();
    await t.reset();
  });
  afterAll(() => t.close());

  it('registers, signs in and reads the current user through the cookie', async () => {
    const registered = await t.http().post('/api/auth/register').send(account).expect(201);
    expect(registered.body.data.user).toMatchObject({ email: 'ada@example.com', role: 'USER' });
    expect(JSON.stringify(registered.body)).not.toContain('passwordHash');

    const login = await t.http().post('/api/auth/login').send(credentials).expect(200);
    const cookie = login.get('Set-Cookie')?.[0] ?? '';
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);

    const me = await t.http().get('/api/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body.data.name).toBe('Ada');

    const stored = await t.prisma.user.findUniqueOrThrow({ where: { email: 'ada@example.com' } });
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await t.http().post('/api/auth/login').send({ ...credentials, password: 'wrong' }).expect(401);
    const unknown = await t
      .http()
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong' })
      .expect(401);
    const withoutId = ({ body }: { body: { error: object } }) => ({ ...body.error, requestId: undefined });
    expect(withoutId(wrong)).toEqual(withoutId(unknown));
  });

  it('rejects a duplicate email', () =>
    t.http().post('/api/auth/register').send(account).expect(409));

  it('reports field errors and refuses to accept a role', async () => {
    const { body } = await t
      .http()
      .post('/api/auth/register')
      .send({ name: '', email: 'nope', password: 'short', role: 'ADMIN' })
      .expect(400);
    const fields = body.error.details.map(({ field }: { field: string }) => field).sort();
    expect(fields).toEqual(['email', 'name', 'password', 'role']);
  });

  it.each(['/api/auth/me', '/api/repositories', '/api/pull-requests', '/api/reviews', '/api/github/status'])(
    'protects %s',
    async (path) => {
      const { body } = await t.http().get(path).expect(401);
      expect(body.error.code).toBe('UNAUTHORIZED');
    },
  );

  it('limits admin routes to admins', async () => {
    await t.get('/api/users', await t.createUser()).expect(403);
    await t.get('/api/webhooks/events', await t.createUser()).expect(403);
    await t.get('/api/users', await t.createUser('ADMIN')).expect(200);
  });

  it('stops accepting a token once its user is deleted', async () => {
    const session = await t.createUser();
    await t.prisma.user.delete({ where: { id: session.id } });
    await t.get('/api/auth/me', session).expect(401);
  });

  it('serves health and the OpenAPI document', async () => {
    const health = await t.http().get('/api/health').expect(200);
    expect(health.body.data).toEqual({ status: 'ok', checks: { database: 'up', redis: 'up', workers: 'up' } });
    const docs = await t.http().get('/api/docs-json').expect(200);
    expect(Object.keys(docs.body.paths)).toEqual(
      expect.arrayContaining(['/api/auth/login', '/api/pull-requests/{id}/files', '/api/webhooks/github']),
    );
  });

  it.each([
    ['one address', () => '10.0.0.1', (i: number) => `user${i}@example.com`],
    ['one account from many addresses', (i: number) => `10.0.1.${i}`, () => 'target@example.com'],
  ])('limits password guesses for %s', async (_name, address, email) => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const { status } = await t
        .http()
        .post('/api/auth/login')
        .set('X-Forwarded-For', address(i))
        .send({ email: email(i), password: 'x' });
      statuses.push(status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);
  });
});
