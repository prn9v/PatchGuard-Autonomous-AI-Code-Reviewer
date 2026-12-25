import { addPullRequest, installation, INSTALLATION_ID, pullRequest, repository, sha } from './support/fixtures';
import { Session, TestApp } from './support/test-app';

describe('Repositories, pull requests and reviews (integration)', () => {
  let t: TestApp;
  let member: Session;
  let outsider: Session;
  const api = repository(71, 'api');
  const secret = repository(72, 'secret');

  const connect = async (session: Session, code: string) => {
    const urls = await t.post('/api/github/connect-urls', session).expect(200);
    const state = new URL(urls.body.data.installUrl).searchParams.get('state');
    return t.post('/api/github/connect', session, { code, state });
  };
  const ingest = async (repo: typeof api, number: number) => {
    await t
      .deliver('pull_request', {
        action: 'opened',
        number,
        installation: { id: INSTALLATION_ID },
        repository: repo,
      })
      .expect(202);
    await t.settle();
  };
  const titles = (body: { data: { title: string }[] }) => body.data.map(({ title }) => title);

  beforeAll(async () => {
    t = await TestApp.create();
    await t.reset();
    t.github.installations.set(INSTALLATION_ID, installation);
    t.github.repositories.set(INSTALLATION_ID, [api, secret]);
    // GitHub lets this person read only one of the installation's two repositories.
    t.github.people.set('member-code', { id: 11, login: 'member', repositoryIds: [71] });
    [member, outsider] = [await t.createUser(), await t.createUser()];

    addPullRequest(t.github, pullRequest(api, 1, { title: 'Add login', updated_at: '2026-12-01T10:00:00Z' }));
    addPullRequest(
      t.github,
      pullRequest(api, 2, { title: 'Fix 100% CPU', updated_at: '2026-12-05T10:00:00Z', head: { ref: 'cpu', sha: sha('c') } }),
      3,
    );
    addPullRequest(t.github, pullRequest(secret, 3, { title: 'Rotate keys' }));
    await ingest(api, 1);
    await ingest(api, 2);
    await ingest(secret, 3);
  });
  afterAll(() => t.close());

  it('shows nothing before GitHub is connected', async () => {
    const { body } = await t.get('/api/pull-requests', member).expect(200);
    expect(body).toEqual({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
  });

  it('refuses a connection state that belongs to someone else', async () => {
    const urls = await t.post('/api/github/connect-urls', outsider).expect(200);
    const state = new URL(urls.body.data.authorizeUrl).searchParams.get('state');
    await t.post('/api/github/connect', member, { code: 'member-code', state }).expect(400);
    // A state token must not work as an access token either.
    await t.get('/api/auth/me', { id: outsider.id, token: String(state) }).expect(401);
  });

  it('imports only the repositories the person can read on GitHub', async () => {
    const response = await connect(member, 'member-code');
    expect(response.body).toEqual({ data: { githubLogin: 'member', repositoryCount: 1 } });

    const { body } = await t.get('/api/repositories', member).expect(200);
    expect(body.data).toEqual([
      expect.objectContaining({ fullName: 'acme/api', connectionStatus: 'CONNECTED', pullRequestCount: 2 }),
    ]);
    const status = await t.get('/api/github/status', member).expect(200);
    expect(status.body.data).toMatchObject({
      configured: true,
      connected: true,
      installations: [{ accountLogin: 'acme', repositoryCount: 1 }],
    });
  });

  it('refuses to link one GitHub account to two users, and a bad code', async () => {
    expect((await connect(outsider, 'member-code')).status).toBe(409);
    expect((await connect(outsider, 'unknown-code')).status).toBe(400);
  });

  it('hides everything else from people without access', async () => {
    const hidden = await t.prisma.pullRequest.findFirstOrThrow({ where: { prNumber: 3 } });
    const run = await t.prisma.reviewRun.findFirstOrThrow({ where: { pullRequestId: hidden.id } });
    await t.get(`/api/pull-requests/${hidden.id}`, member).expect(404);
    await t.get(`/api/pull-requests/${hidden.id}/files`, member).expect(404);
    await t.get(`/api/reviews/${run.id}`, member).expect(404);
    await t.get(`/api/repositories/${hidden.repositoryId}`, member).expect(404);
    await t.http().delete(`/api/repositories/${hidden.repositoryId}`).auth(member.token, { type: 'bearer' }).expect(404);
    await t.post(`/api/repositories/${hidden.repositoryId}/reconnect`, member).expect(404);
    const filtered = await t.get(`/api/pull-requests?repositoryId=${hidden.repositoryId}`, member).expect(200);
    expect(filtered.body.meta.total).toBe(0);

    const admin = await t.createUser('ADMIN');
    expect((await t.get('/api/pull-requests', admin)).body.meta.total).toBe(3);
  });

  it('sorts, searches, filters and pages pull requests', async () => {
    const list = async (query: string) => (await t.get(`/api/pull-requests?${query}`, member).expect(200)).body;
    expect(titles(await list(''))).toEqual(['Fix 100% CPU', 'Add login']);
    expect(titles(await list('sortBy=prNumber&sortOrder=asc'))).toEqual(['Add login', 'Fix 100% CPU']);
    expect(titles(await list('search=LOGIN'))).toEqual(['Add login']);
    expect(titles(await list('search=%232'))).toEqual(['Fix 100% CPU']);
    expect(titles(await list('reviewStatus=COMPLETED'))).toEqual([]);
    expect(titles(await list('reviewStatus=PENDING&status=OPEN'))).toHaveLength(2);
    const page = await list('page=2&pageSize=1');
    expect(titles(page)).toEqual(['Add login']);
    expect(page.meta).toEqual({ page: 2, pageSize: 1, total: 2, totalPages: 2 });
    await t.get('/api/pull-requests?pageSize=1000', member).expect(400);
    await t.get('/api/pull-requests?sortBy=passwordHash', member).expect(400);
    await t.get('/api/pull-requests/not-a-uuid', member).expect(400);
  });

  it('returns pull request details, files and reviews', async () => {
    const { id } = await t.prisma.pullRequest.findFirstOrThrow({ where: { prNumber: 2 } });
    const detail = await t.get(`/api/pull-requests/${id}`, member).expect(200);
    expect(detail.body.data).toMatchObject({
      sourceBranch: 'cpu',
      targetBranch: 'main',
      changedFiles: 3,
      reviewStatus: 'PENDING',
      updatedAt: '2026-12-05T10:00:00.000Z',
      commits: [{ message: 'Change things' }],
      reviews: [{ status: 'PENDING', commitSha: sha('c') }],
    });
    const files = await t.get(`/api/pull-requests/${id}/files?pageSize=2`, member).expect(200);
    expect(files.body.data).toHaveLength(2);
    expect(files.body.meta.total).toBe(3);

    const reviews = await t.get('/api/reviews?status=PENDING', member).expect(200);
    expect(reviews.body.meta.total).toBe(2);
    const reviewId = reviews.body.data[0].id;
    const review = await t.get(`/api/reviews/${reviewId}`, member).expect(200);
    expect(review.body.data.pullRequest.repositoryFullName).toBe('acme/api');
  });

  it('disconnects a repository, keeps its history and reconnects it', async () => {
    const { id } = await t.prisma.repository.findFirstOrThrow({ where: { name: 'api' } });
    await t.http().delete(`/api/repositories/${id}`).auth(member.token, { type: 'bearer' }).expect(204);
    const off = await t.get('/api/repositories?isActive=false', member).expect(200);
    expect(off.body.data).toEqual([
      expect.objectContaining({ connectionStatus: 'DISCONNECTED', pullRequestCount: 2 }),
    ]);
    // Refreshing access must not switch it back on.
    await connect(member, 'member-code');
    expect((await t.get('/api/repositories?isActive=true', member)).body.meta.total).toBe(0);

    const on = await t.post(`/api/repositories/${id}/reconnect`, member).expect(200);
    expect(on.body.data.connectionStatus).toBe('CONNECTED');
  });

  it('drops access that the person lost on GitHub', async () => {
    t.github.people.set('member-code', { id: 11, login: 'member', repositoryIds: [] });
    await connect(member, 'member-code');
    expect((await t.get('/api/repositories', member)).body.meta.total).toBe(0);
  });
});
