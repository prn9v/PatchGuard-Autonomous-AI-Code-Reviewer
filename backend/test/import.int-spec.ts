import { PullRequestImportService } from '../src/modules/pull-requests/pull-request-import.service';
import { addPullRequest, installation, INSTALLATION_ID, pullRequest, repository, sha } from './support/fixtures';
import { type Session, TestApp } from './support/test-app';

/** No webhook is delivered in any of these tests. */
describe('Import of open pull requests (integration)', () => {
  let t: TestApp;
  let member: Session;
  const tube = repository(61, 'tube');
  const other = repository(62, 'other');

  const connect = async () => {
    const urls = await t.post('/api/github/connect-urls', member).expect(200);
    const state = new URL(urls.body.data.installUrl).searchParams.get('state');
    await t.post('/api/github/connect', member, { code: 'member-code', state }).expect(200);
  };
  const runImport = async (session = member) => (await t.post('/api/pull-requests/import', session).expect(200)).body.data;
  const list = async () => (await t.get('/api/pull-requests?sortBy=prNumber&sortOrder=asc', member).expect(200)).body.data;

  beforeAll(async () => {
    t = await TestApp.create();
  });
  beforeEach(async () => {
    await t.reset();
    t.github.installations.set(INSTALLATION_ID, installation);
    t.github.repositories.set(INSTALLATION_ID, [tube, other]);
    t.github.people.set('member-code', { id: 11, login: 'member', repositoryIds: [61] });
    member = await t.createUser();
  });
  afterAll(() => t.close());

  it('shows a pull request that was opened before the repository was connected', async () => {
    addPullRequest(t.github, pullRequest(tube, 5, { title: 'Update README.md' }));
    addPullRequest(t.github, pullRequest(tube, 4, { state: 'closed' }));
    addPullRequest(t.github, pullRequest(other, 1));
    await connect();
    // Only the repository that this person can read.
    expect(await runImport()).toEqual({ finished: true, repositories: 1, updated: 1, failed: [] });
    expect(await list()).toEqual([
      expect.objectContaining({ prNumber: 5, title: 'Update README.md', status: 'OPEN', reviewStatus: 'PENDING' }),
    ]);
    expect(await runImport()).toMatchObject({ updated: 0 });
  });

  it('finds new commits and closed pull requests', async () => {
    addPullRequest(t.github, pullRequest(tube, 1));
    addPullRequest(t.github, pullRequest(tube, 2));
    await connect();
    await runImport();
    addPullRequest(t.github, pullRequest(tube, 1, { head: { ref: 'f', sha: sha('b') }, updated_at: '2026-12-03T10:00:00Z' }));
    addPullRequest(t.github, pullRequest(tube, 2, { state: 'closed', merged: true, updated_at: '2026-12-03T10:00:00Z' }));
    expect(await runImport()).toMatchObject({ updated: 2 });
    expect(await list()).toMatchObject([{ status: 'OPEN' }, { status: 'MERGED' }]);
    expect((await t.prisma.pullRequest.findFirstOrThrow({ where: { prNumber: 1 } })).commitSha).toBe(sha('b'));
  });

  it('imports everything on its regular run, and leaves disconnected repositories alone', async () => {
    addPullRequest(t.github, pullRequest(tube, 1));
    addPullRequest(t.github, pullRequest(other, 2));
    await connect();
    await t.prisma.repository.updateMany({ where: { name: 'tube' }, data: { isActive: false } });
    expect(await t.app.get(PullRequestImportService).importAll()).toMatchObject({ repositories: 1, updated: 1 });
    expect(await t.prisma.pullRequest.findMany({ select: { prNumber: true } })).toEqual([{ prNumber: 2 }]);
  });

  it('names what GitHub refuses, and does nothing without a connection', async () => {
    expect(await runImport()).toEqual({ finished: true, repositories: 0, updated: 0, failed: [] });
    await connect();
    t.github.installations.clear();
    expect(await runImport()).toMatchObject({ failed: ['acme'] });
    await t.http().post('/api/pull-requests/import').expect(401);
  });
});
