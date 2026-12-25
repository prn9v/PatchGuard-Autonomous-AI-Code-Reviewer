import { WebhookRecoveryService } from '../src/modules/webhooks/webhook-recovery.service';
import { addPullRequest, installation, INSTALLATION_ID, pullRequest, repository, sha } from './support/fixtures';
import { TestApp } from './support/test-app';

describe('GitHub webhooks (integration)', () => {
  let t: TestApp;
  const repo = repository(71, 'api');
  const event = (action: string, number = 7) => ({
    action,
    number,
    installation: { id: INSTALLATION_ID },
    repository: repo,
  });

  beforeAll(async () => {
    t = await TestApp.create();
  });
  beforeEach(async () => {
    await t.reset();
    t.github.installations.set(INSTALLATION_ID, installation);
    t.github.repositories.set(INSTALLATION_ID, [repo]);
    addPullRequest(t.github, pullRequest(repo, 7));
  });
  afterAll(() => t.close());

  const open = async (action = 'opened') => {
    await t.deliver('pull_request', event(action)).expect(202);
    await t.settle();
  };
  const runs = () => t.prisma.reviewRun.findMany({ orderBy: { createdAt: 'asc' } });

  it('stores a new pull request with its files, commits and one pending review', async () => {
    addPullRequest(t.github, pullRequest(repo, 7), 130); // more than one page
    await open();

    const stored = await t.prisma.pullRequest.findFirstOrThrow({
      include: { files: true, commits: true, reviewRuns: true, repository: true },
    });
    expect(stored).toMatchObject({ prNumber: 7, title: 'Change 7', status: 'OPEN', author: 'octo-dev' });
    expect(stored.files).toHaveLength(130);
    expect(stored.commits).toHaveLength(1);
    expect(stored.repository.fullName).toBe('acme/api');
    expect(stored.reviewRuns).toEqual([
      expect.objectContaining({ id: stored.currentReviewRunId, status: 'PENDING', commitSha: sha('a') }),
    ]);
    const webhook = await t.prisma.webhookEvent.findFirstOrThrow();
    expect(webhook).toMatchObject({ processingStatus: 'PROCESSED', attempts: 1 });
  });

  it('rejects an invalid signature and stores nothing', async () => {
    const { body } = await t
      .deliver('pull_request', event('opened'), { signature: `sha256=${'0'.repeat(64)}` })
      .expect(401);
    expect(body.error.message).toBe('Invalid webhook signature');
    expect(await t.prisma.webhookEvent.count()).toBe(0);
  });

  it('processes a delivery id once, also when copies arrive at the same time', async () => {
    const send = () => t.deliver('pull_request', event('opened'), { deliveryId: 'same-delivery' });
    const responses = await Promise.all([send(), send(), send()]);
    const results = responses.map(({ body }) => body.data.result).sort();
    expect(results).toEqual(['accepted', 'duplicate', 'duplicate']);
    await t.settle();
    expect(await t.prisma.webhookEvent.count()).toBe(1);
    expect(await runs()).toHaveLength(1);
  });

  it('does not create a second review when different deliveries name the same commit', async () => {
    await Promise.all([
      t.deliver('pull_request', event('opened')),
      t.deliver('pull_request', event('synchronize')),
      t.deliver('pull_request', event('reopened')),
    ]);
    await t.settle();
    expect(await runs()).toHaveLength(1);
  });

  it('replaces the review when new commits are pushed', async () => {
    await open();
    addPullRequest(
      t.github,
      pullRequest(repo, 7, { head: { ref: 'feature-7', sha: sha('b') }, updated_at: '2026-12-02T10:00:00Z' }),
    );
    await open('synchronize');
    expect((await runs()).map(({ commitSha, status }) => [commitSha[0], status])).toEqual([
      ['a', 'CANCELLED'],
      ['b', 'PENDING'],
    ]);
  });

  it('cancels the review on close and restores it on reopen', async () => {
    await open();
    addPullRequest(t.github, pullRequest(repo, 7, { state: 'closed', updated_at: '2026-12-02T10:00:00Z' }));
    await open('closed');
    expect((await runs())[0]?.status).toBe('CANCELLED');
    expect((await t.prisma.pullRequest.findFirstOrThrow()).status).toBe('CLOSED');

    addPullRequest(t.github, pullRequest(repo, 7, { updated_at: '2026-12-03T10:00:00Z' }));
    await open('reopened');
    expect(await runs()).toEqual([expect.objectContaining({ status: 'PENDING', completedAt: null })]);
  });

  it('marks a merged pull request as merged', async () => {
    addPullRequest(t.github, pullRequest(repo, 7, { state: 'closed', merged: true }));
    await open('closed');
    expect((await t.prisma.pullRequest.findFirstOrThrow()).status).toBe('MERGED');
    expect(await runs()).toHaveLength(0);
  });

  it('acknowledges events it does not support without storing them', async () => {
    const labeled = await t.deliver('pull_request', event('labeled')).expect(202);
    expect(labeled.body.data.result).toBe('ignored');
    await t.deliver('ping', { zen: 'Keep it logically awesome.' }).expect(202);
    expect(await t.prisma.webhookEvent.count()).toBe(0);
  });

  it('retries after a temporary GitHub failure', async () => {
    t.github.failures = 1;
    await open();
    const webhook = await t.prisma.webhookEvent.findFirstOrThrow();
    expect(webhook).toMatchObject({ processingStatus: 'PROCESSED', attempts: 2, lastError: null });
  });

  it('gives up on a permanent failure, then lets an admin or a redelivery retry it', async () => {
    const deliveryId = 'will-fail-first';
    t.github.pulls.clear();
    await t.deliver('pull_request', event('opened'), { deliveryId }).expect(202);
    await t.settle();
    const failed = await t.prisma.webhookEvent.findFirstOrThrow();
    expect(failed).toMatchObject({ processingStatus: 'FAILED', attempts: 1 });
    expect(failed.lastError).toContain('404');

    const admin = await t.createUser('ADMIN');
    await t.post(`/api/webhooks/events/${failed.id}/retry`, admin).expect(202);
    await t.settle();
    expect((await t.prisma.webhookEvent.findFirstOrThrow()).processingStatus).toBe('FAILED');

    addPullRequest(t.github, pullRequest(repo, 7));
    const again = await t.deliver('pull_request', event('opened'), { deliveryId }).expect(202);
    expect(again.body.data.result).toBe('accepted');
    await t.settle();
    expect((await t.prisma.webhookEvent.findFirstOrThrow()).processingStatus).toBe('PROCESSED');
  });

  it('recovers an event that was stored but never queued', async () => {
    await t.prisma.webhookEvent.create({
      data: {
        githubDeliveryId: 'lost',
        eventType: 'pull_request',
        action: 'opened',
        payload: { ...event('opened'), repository: { ...repo } },
        receivedAt: new Date(Date.now() - 120_000),
      },
    });
    expect(await t.app.get(WebhookRecoveryService).recover()).toBe(1);
    await t.settle();
    expect(await runs()).toHaveLength(1);
  });

  it('ignores repositories that were disconnected in PatchGuard', async () => {
    await open();
    await t.prisma.repository.updateMany({ data: { isActive: false } });
    await t.prisma.pullRequest.deleteMany();
    await open('synchronize');
    expect(await t.prisma.pullRequest.count()).toBe(0);
    expect(await t.prisma.webhookEvent.count({ where: { processingStatus: 'IGNORED' } })).toBe(1);
  });

  it('follows the installation through repository changes and removal', async () => {
    const deliver = async (name: string, payload: object) => {
      await t.deliver(name, { installation: { id: INSTALLATION_ID }, ...payload }).expect(202);
      await t.settle();
    };
    const state = async () =>
      (await t.prisma.repository.findMany({ orderBy: { name: 'asc' } })).map((r) => [r.name, r.isActive]);

    await deliver('installation', { action: 'created' });
    expect(await state()).toEqual([['api', true]]);

    const web = repository(72, 'web');
    t.github.repositories.set(INSTALLATION_ID, [web]);
    await deliver('installation_repositories', {
      action: 'added',
      repositories_added: [{ id: 72 }],
      repositories_removed: [{ id: 71 }],
    });
    expect(await state()).toEqual([
      ['api', false],
      ['web', true],
    ]);

    await deliver('installation', { action: 'deleted' });
    expect(await state()).toEqual([
      ['api', false],
      ['web', false],
    ]);
    expect(await t.prisma.githubInstallation.count()).toBe(0);
  });
});
