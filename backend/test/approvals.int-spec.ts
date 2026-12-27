import type { ReviewRunStatus } from '@prisma/client';
import { ReviewRecoveryService } from '../src/modules/ai/review-recovery.service';
import { FakeGemini } from './support/fake-gemini';
import { FakeSandbox, nodeProject, sandboxTest, testStep } from './support/fake-sandbox';
import { addReviewablePullRequest, installation, INSTALLATION_ID, pullRequest, repository, sha } from './support/fixtures';
import { doubleCharge, FIX, SERVICE, sqlInjection, TEST } from './support/payment-repo';
import { type GeminiSettings, type Session, TestApp } from './support/test-app';

const KEY = 'acme/payments#7';
const REGRESSION = `Error: charged twice\n    at PaymentService.processPayment (/work/src/${SERVICE}:9:11)`;

/** From verification to the review on GitHub. PostgreSQL and Redis are real; GitHub, Gemini and the sandbox are local servers. */
describe('Verification, approval and publishing (integration)', () => {
  const gemini = new FakeGemini();
  const sandbox = new FakeSandbox();
  const repo = repository(82, 'payments');
  let settings: GeminiSettings;
  let sandboxUrl: string;
  let t: TestApp;
  let admin: Session;

  beforeAll(async () => {
    settings = { apiKey: 'test-gemini-key', model: 'gemini-test', apiUrl: await gemini.start() };
    sandboxUrl = await sandbox.start();
    t = await TestApp.create(settings, sandboxUrl);
  });
  beforeEach(async () => {
    await t.reviewQueue.drain(true);
    await t.reset();
    gemini.reset();
    sandbox.reset();
    seedGithub();
    admin = await t.createUser('ADMIN');
  });
  afterAll(async () => {
    await t.close();
    await gemini.stop();
    await sandbox.stop();
  });

  const seedGithub = () => {
    t.github.installations.set(INSTALLATION_ID, installation);
    t.github.repositories.set(INSTALLATION_ID, [repo]);
    addReviewablePullRequest(t.github, pullRequest(repo, 7));
  };
  const deliver = async (action = 'opened') => {
    await t.deliver('pull_request', { action, number: 7, installation: { id: INSTALLATION_ID }, repository: repo }).expect(202);
    await t.settle();
  };
  const currentRun = async () => {
    const pull = await t.prisma.pullRequest.findFirstOrThrow({ include: { currentReviewRun: true } });
    return { ...pull.currentReviewRun!, pullId: pull.id };
  };
  const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean, what: string): Promise<T> => {
    const deadline = Date.now() + 15_000;
    let value = await read();
    while (!done(value)) {
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(value)}`);
      await new Promise((resolve) => setTimeout(resolve, 40));
      value = await read();
    }
    return value;
  };
  const reach = (status: ReviewRunStatus) => until(currentRun, (run) => run.status === status, status);
  const approvalOf = async (id: string, session = admin) => (await t.get(`/api/reviews/${id}/approval`, session).expect(200)).body.data;
  /** Waits for the approval request with this number and returns its id. Asks the database, because the API limits requests. */
  const revision = async (number: number) => {
    const open = () => t.prisma.approvalRequest.findFirst({ where: { revision: number, status: 'PENDING', reviewRun: { status: 'AWAITING_APPROVAL' } } });
    const request = await until(open, (found) => found !== null, `revision ${number}`);
    return { id: request!.reviewRunId, approvalId: request!.id };
  };
  const waiting = async () => {
    await deliver();
    return revision(1);
  };
  const findingsOf = async (id: string) => (await t.get(`/api/reviews/${id}/findings`, admin).expect(200)).body.data;
  const publicationOf = async (id: string) => (await t.get(`/api/reviews/${id}/publication`, admin).expect(200)).body.data;
  const approve = (id: string, approvalId: string, session = admin) =>
    t.post(`/api/reviews/${id}/approval`, session, { approvalId, action: 'APPROVE' });
  const posts = () => t.github.requests.filter((request) => request === 'POST /repos/acme/payments/pulls/7/reviews').length;

  describe('SandboxedVerifier', () => {
    it('compares with the commit before the change and stores results and logs', async () => {
      sandbox.answer = ({ commitSha }) => ({
        projects: [nodeProject(testStep([commitSha === sha('0') ? sandboxTest() : sandboxTest({ status: 'FAILED', message: REGRESSION })], { stderr: 'password = "very-secret-value"\u0000' }))],
      });
      const { id } = await waiting();
      expect(sandbox.runs).toMatchObject([
        { commitSha: sha('a'), testFiles: [TEST], analysis: true, archive: `archive of ${sha('a')}` },
        { commitSha: sha('0'), analysis: false, archive: `archive of ${sha('0')}` },
      ]);
      expect(sandbox.runs[0]!.changedFiles).toContain(SERVICE);
      expect(sandbox.deleted).toHaveLength(2);

      const { body } = await t.get(`/api/reviews/${id}/verification`, admin).expect(200);
      expect(body.data).toMatchObject([
        {
          target: 'HEAD',
          status: 'COMPLETED',
          executionEnvironment: 'Node.js 22',
          commitSha: sha('a'),
          exitCode: 1,
          duration: 1235,
          steps: [{ tool: 'Jest', outcome: 'FAILED', stderr: 'password = "[REDACTED]"' }],
        },
        { target: 'BASE', status: 'COMPLETED', commitSha: sha('0'), exitCode: 0 },
      ]);
      expect(body.data[0].results).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'FINDING', status: 'VERIFIED' }),
          expect.objectContaining({ kind: 'TEST', status: 'FAILED', testName: `${TEST}: charges once` }),
        ]),
      );
      expect(await findingsOf(id)).toMatchObject([{ verification: { status: 'VERIFIED', source: 'charges once' } }]);
    });

    it.each([
      ['the sandbox fails', () => (sandbox.answer = () => ({ error: 'Docker is not available.' })), 'EXECUTION_FAILED', 'Docker is not available.'],
      ['the source cannot be downloaded', () => (t.github.archives = false), 'EXECUTION_FAILED', 'The source code could not be downloaded from GitHub.'],
      ['the project type is unknown', () => (sandbox.answer = () => ({ projects: [] })), 'INCONCLUSIVE', 'Nothing was run for this commit.'],
    ])('goes on when %s', async (_name, arrange, status, explanation) => {
      arrange();
      const { id } = await waiting();
      expect(await findingsOf(id)).toMatchObject([{ verification: { status, explanation } }]);
    });

    it('stops the sandbox when the review is cancelled', async () => {
      sandbox.answer = () => ({ hang: true });
      await deliver();
      await until(() => Promise.resolve(sandbox.runs.length), (count) => count > 0, 'the sandbox');
      const { id } = await currentRun();
      const running = await t.get(`/api/reviews/${id}/verification`, admin).expect(200);
      expect(running.body.data).toMatchObject([{ status: 'RUNNING' }]);
      await t.post(`/api/reviews/${id}/cancel`, admin).expect(200);
      await until(() => Promise.resolve(sandbox.deleted.length), (count) => count > 0, 'the cleanup');
    });
  });

  describe('publishing', () => {
    it('publishes nothing before a person approves, and then exactly what was shown', async () => {
      const { id, approvalId } = await waiting();
      expect(posts()).toBe(0);
      const { preview } = await publicationOf(id);
      expect(preview.comments).toMatchObject([{ path: SERVICE, startLine: 8, line: 9 }]);

      await approve(id, approvalId).expect(202);
      const run = await reach('COMPLETED');
      expect(run.summary).toContain('published on GitHub');
      const [review] = t.github.reviews.get(KEY)!;
      expect(review!.request).toMatchObject({ commit_id: sha('a'), event: 'COMMENT' });
      expect(review!.request.body).toContain(preview.body);
      expect(review!.request.comments[0]!.body).toBe(preview.comments[0].body);
      expect(review!.request.comments[0]).not.toHaveProperty('findingId');

      const { reviews } = await publicationOf(id);
      expect(reviews).toMatchObject([
        { reviewStatus: 'PUBLISHED', githubReviewId: '9000', htmlUrl: review!.html_url, publishedBy: { id: admin.id }, body: preview.body },
      ]);
      const { history } = await approvalOf(id);
      expect(history).toMatchObject([{ revision: 1, status: 'APPROVED', decidedBy: { id: admin.id }, approvedAt: expect.any(String) }]);
      // Only the steps after the pause ran. Nothing was investigated again.
      expect(gemini.countOf('planner')).toBe(1);
      expect(run.attempt).toBe(2);
    });

    it('accepts one of several decisions that arrive together', async () => {
      const { id, approvalId } = await waiting();
      const answers = await Promise.all([
        approve(id, approvalId),
        approve(id, approvalId),
        t.post(`/api/reviews/${id}/reject`, admin, { approvalId }),
        approve(id, approvalId),
      ]);
      expect(answers.map(({ status }) => status).sort()).toEqual([202, 409, 409, 409]);
      await reach('COMPLETED');
      await approve(id, approvalId).expect(409);
      expect(t.github.reviews.get(KEY)?.length ?? 0).toBeLessThanOrEqual(1);
      expect((await approvalOf(id)).history).toHaveLength(1);
    });

    it('finds a review whose answer was lost, instead of sending it again', async () => {
      const { id, approvalId } = await waiting();
      t.github.reviewFaults = ['lost'];
      await approve(id, approvalId).expect(202);
      await reach('COMPLETED');
      expect(posts()).toBe(1);
      expect(t.github.reviews.get(KEY)).toHaveLength(1);
      expect((await publicationOf(id)).reviews).toMatchObject([{ reviewStatus: 'PUBLISHED', githubReviewId: '9000' }]);
    });

    it('waits as long as GitHub asks before it tries again', async () => {
      const { id, approvalId } = await waiting();
      t.github.reviewFaults = [{ status: 403, headers: { 'retry-after': '1' } }];
      await approve(id, approvalId).expect(202);
      await reach('COMPLETED');
      expect(posts()).toBe(2);
      expect(t.github.reviews.get(KEY)).toHaveLength(1);
    });

    it('explains a missing permission, and publishes after it was granted', async () => {
      const { id, approvalId } = await waiting();
      t.github.reviewFaults = [{ status: 403 }];
      await approve(id, approvalId).expect(202);
      const failed = await reach('FAILED');
      expect(failed.failureReason).toContain('Pull requests: Read and write');
      expect((await publicationOf(id)).reviews).toMatchObject([{ reviewStatus: 'FAILED' }]);

      await t.post(`/api/reviews/${failed.pullId}/start`, admin).expect(202);
      await reach('COMPLETED');
      expect(t.github.reviews.get(KEY)).toHaveLength(1);
      expect((await publicationOf(id)).reviews).toMatchObject([{ reviewStatus: 'PUBLISHED' }]);
    });

    it('puts everything into the summary when GitHub refuses the positions', async () => {
      const { id, approvalId } = await waiting();
      t.github.reviewFaults = [{ status: 422 }];
      await approve(id, approvalId).expect(202);
      await reach('COMPLETED');
      const [review] = t.github.reviews.get(KEY)!;
      expect(review!.request.comments).toEqual([]);
      expect(review!.request.body).toContain('A payment can be charged twice');
    });

    it('does not publish on another commit than the reviewed one', async () => {
      const { id, approvalId } = await waiting();
      // The webhook about the new commit has not arrived yet.
      t.github.pulls.get(KEY)!.pull.head.sha = sha('b');
      await approve(id, approvalId).expect(202);
      expect((await reach('FAILED')).failureReason).toBe('The pull request has a newer commit.');
      expect(posts()).toBe(0);
    });

    it('does not publish speculative findings', async () => {
      gemini.replies.generator = () => ({ findings: [doubleCharge({ confidence: 0.2 })], contextRequests: [], conclusion: '' });
      sandbox.answer = () => ({ projects: [] });
      const { id, approvalId } = await waiting();
      expect((await publicationOf(id)).preview).toMatchObject({ comments: [], withheld: [{ reason: expect.stringContaining('below 50%') }] });
      await approve(id, approvalId).expect(409);
      expect((await approvalOf(id)).current.id).toBe(approvalId);
    });
  });

  describe('decisions', () => {
    it('ends without publishing when the review is rejected', async () => {
      const { id, approvalId } = await waiting();
      await t.post(`/api/reviews/${id}/reject`, admin, { approvalId, note: 'Not a real problem' }).expect(202);
      expect((await reach('COMPLETED')).summary).toContain('decided not to publish');
      expect(posts()).toBe(0);
      expect((await approvalOf(id)).history).toMatchObject([{ status: 'REJECTED', note: 'Not a real problem', rejectedAt: expect.any(String) }]);
    });

    it('publishes edited findings after they were checked and approved again', async () => {
      gemini.replies.generator = (call) =>
        call.prompt.includes('charged twice')
          ? { findings: [doubleCharge(), sqlInjection()], contextRequests: [], conclusion: '' }
          : { findings: [], contextRequests: [], conclusion: '' };
      const { id, approvalId } = await waiting();
      const all = await findingsOf(id);
      const charge = all.find(({ category }: { category: string }) => category === 'PAYMENT_STATE_TRANSITION');
      const sql = all.find(({ category }: { category: string }) => category === 'SQL_INJECTION');
      const edit = (edits: object[]) => t.post(`/api/reviews/${id}/approval`, admin, { approvalId, action: 'EDIT', edits });

      // Text that says nothing, lines that do not exist, lines without the evidence, and foreign findings.
      await edit([{ findingId: charge.id, title: 'x' }]).expect(400);
      const outside = await edit([{ findingId: charge.id, lineNumber: 900, endLine: 901 }]).expect(422);
      expect(outside.body.error.message).toContain('do not exist');
      await edit([{ findingId: charge.id, lineNumber: 9, endLine: 2 }]).expect(422);
      await edit([{ findingId: charge.id }]).expect(422);
      await edit([{ findingId: approvalId, exclude: true }]).expect(400);
      await edit([]).expect(400);
      expect((await approvalOf(id)).current.id).toBe(approvalId);

      await edit([
        { findingId: charge.id, title: 'Payments are charged again', severity: 'CRITICAL', lineNumber: 9, endLine: 9, suggestedFix: null },
        { findingId: sql.id, exclude: true },
      ]).expect(202);
      const second = await revision(2);
      expect(await findingsOf(id)).toMatchObject([
        { title: 'Payments are charged again', severity: 'CRITICAL', lineNumber: 9, suggestedFix: null, editedAt: expect.any(String) },
      ]);
      // The first request was answered, so it cannot approve the changed version.
      await approve(id, approvalId).expect(409);
      expect((await approvalOf(id)).history).toMatchObject([{ status: 'PENDING', requestedBy: { id: admin.id } }, { status: 'EDITED' }]);

      await approve(id, second.approvalId).expect(202);
      await reach('COMPLETED');
      const [review] = t.github.reviews.get(KEY)!;
      expect(review!.request.comments).toHaveLength(1);
      expect(review!.request.comments[0]).toMatchObject({ line: 9 });
      expect(review!.request.comments[0]!.body).toContain('[CRITICAL] Payments are charged again');
      expect(gemini.countOf('generator')).toBeLessThanOrEqual(2);
    });

    it('investigates again with the note, without planning from the beginning', async () => {
      const { id, approvalId } = await waiting();
      const calls = gemini.calls.length;
      await t.post(`/api/reviews/${id}/reinvestigate`, admin, { approvalId, note: 'x' }).expect(400);
      await t.post(`/api/reviews/${id}/reinvestigate`, admin, { approvalId, note: 'Is there a lock in the database?' }).expect(202);
      const second = await revision(2);
      const { threadId } = await currentRun();
      expect(threadId).toBe(`${id}:1`);
      expect(gemini.countOf('planner')).toBe(1);
      expect(gemini.calls.slice(calls).find(({ role }) => role === 'generator')?.prompt).toContain('Is there a lock in the database?');
      expect(await findingsOf(id)).toHaveLength(1);
      const old = await t.get(`/api/reviews/${id}/findings?status=REJECTED`, admin).expect(200);
      expect(old.body.data).toMatchObject([{ rejectionReason: 'SUPERSEDED' }]);
      expect(sandbox.runs).toHaveLength(2);
      await approve(id, second.approvalId).expect(202);
      await reach('COMPLETED');
    });

    it('continues after a restart of the server from the same checkpoint', async () => {
      const { id, approvalId } = await waiting();
      const before = await currentRun();
      const reviews = t.github.reviews;
      await t.close();
      t = await TestApp.create(settings, sandboxUrl);
      seedGithub();
      t.github.reviews = reviews;
      await approve(id, approvalId).expect(202);
      const after = await reach('COMPLETED');
      expect(after.threadId).toBe(before.threadId);
      expect(gemini.countOf('planner')).toBe(1);
      expect(sandbox.runs).toHaveLength(1);
      expect(t.github.reviews.get(KEY)).toHaveLength(1);
    });

    it('expires a request that nobody answers', async () => {
      const { id, approvalId } = await waiting();
      const recovery = t.app.get(ReviewRecoveryService);
      await recovery.recover();
      expect((await currentRun()).status).toBe('AWAITING_APPROVAL');
      await recovery.recover(Date.now() + 169 * 3_600_000);
      expect((await reach('COMPLETED')).summary).toContain('Nobody approved it in time');
      expect((await approvalOf(id)).history).toMatchObject([{ status: 'EXPIRED', decidedBy: null }]);
      await approve(id, approvalId).expect(409);
      expect(posts()).toBe(0);
    });

    it('asks again after a cancelled review is continued', async () => {
      const { id, approvalId } = await waiting();
      const { pullId } = await currentRun();
      const calls = gemini.calls.length;
      await t.post(`/api/reviews/${id}/cancel`, admin).expect(200);
      await approve(id, approvalId).expect(409);
      await t.post(`/api/reviews/${pullId}/start`, admin).expect(202);
      const second = await revision(2);
      expect((await approvalOf(id)).history).toMatchObject([{ status: 'PENDING' }, { status: 'CANCELLED' }]);
      expect(gemini.calls).toHaveLength(calls);
      // Starting it once more would discard the open question.
      await t.post(`/api/reviews/${pullId}/start`, admin).expect(409);
      await approve(id, second.approvalId).expect(202);
      await reach('COMPLETED');
    });

    it('withdraws the request when a new commit arrives', async () => {
      const { id, approvalId } = await waiting();
      addReviewablePullRequest(t.github, pullRequest(repo, 7, { head: { ref: 'f', sha: sha('b') }, updated_at: '2026-12-02T10:00:00Z' }));
      await deliver('synchronize');
      await approve(id, approvalId).expect(409);
      expect((await approvalOf(id)).history).toMatchObject([{ status: 'CANCELLED' }]);
    });
  });

  describe('fix patches', () => {
    it('suggests fixes on request and publishes only approved ones', async () => {
      const { id, approvalId } = await waiting();
      expect(gemini.countOf('fixer')).toBe(0);
      await t.post(`/api/reviews/${id}/patches`, admin, { approvalId }).expect(202);
      const second = await revision(2);
      const patches = async () => (await t.get(`/api/reviews/${id}/patches`, admin).expect(200)).body.data;
      const [patch] = await patches();
      expect(patch).toMatchObject({ status: 'PROPOSED', filePath: SERVICE, startLine: 9, endLine: 9, findingTitle: 'A payment can be charged twice' });
      expect(patch.unifiedDiff).toContain('+++ b/src/payments/payment.service.ts');
      expect((await publicationOf(id)).preview.comments[0].body).not.toContain('```suggestion');

      const decide = (action: string) => t.post(`/api/reviews/${id}/patches/${patch.id}/${action}`, admin);
      await decide('reject').expect(200);
      await decide('approve').expect(200);
      await decide('approve').expect(409);
      await approve(id, second.approvalId).expect(202);
      await reach('COMPLETED');
      const [review] = t.github.reviews.get(KEY)!;
      expect(review!.request.comments).toMatchObject([{ line: 9 }]);
      expect(review!.request.comments[0]!.body).toContain(`\`\`\`suggestion\n${FIX.edits[0]!.replacement}\n\`\`\``);
      await decide('reject').expect(409);
      // Nothing but the review was written to GitHub.
      const writes = t.github.requests.filter((request) => !request.startsWith('GET') && !request.includes('access_tokens'));
      expect(writes).toEqual(['POST /repos/acme/payments/pulls/7/reviews']);
    });

    it('keeps a patch that does not apply out of the review', async () => {
      gemini.replies.fixer = () => ({ ...FIX, edits: [{ ...FIX.edits[0], original: 'something else' }] });
      const { id, approvalId } = await waiting();
      await t.post(`/api/reviews/${id}/patches`, admin, { approvalId }).expect(202);
      await revision(2);
      expect(gemini.countOf('fixer')).toBe(2);
      const { body } = await t.get(`/api/reviews/${id}/patches`, admin).expect(200);
      expect(body.data).toMatchObject([{ status: 'INVALID', failureReason: expect.stringContaining('do not contain'), unifiedDiff: '' }]);
      await t.post(`/api/reviews/${id}/patches/${body.data[0].id}/approve`, admin).expect(409);
    });
  });

  describe('permissions', () => {
    const member = async (login: string, permission?: 'write' | 'read') => {
      const session = await t.createUser();
      const { id } = await t.prisma.repository.findFirstOrThrow();
      await t.prisma.repositoryAccess.create({ data: { userId: session.id, repositoryId: id } });
      if (permission) {
        const githubUserId = 700 + t.github.people.size;
        t.github.people.set(login, { id: githubUserId, login, repositoryIds: [] });
        t.github.permissions.set(login, permission);
        await t.prisma.user.update({ where: { id: session.id }, data: { githubUserId } });
      }
      return session;
    };

    it('lets only people with write access on GitHub decide', async () => {
      const { id, approvalId } = await waiting();
      const reader = await member('reader', 'read');
      const unlinked = await member('unlinked');
      expect(await approvalOf(id, reader)).toMatchObject({ canDecide: false, reason: expect.stringContaining('write access') });
      expect(await approvalOf(id, unlinked)).toMatchObject({ canDecide: false, reason: expect.stringContaining('Connect your GitHub') });
      for (const session of [reader, unlinked]) {
        await approve(id, approvalId, session).expect(403);
        await t.post(`/api/reviews/${id}/reject`, session, { approvalId }).expect(403);
        await t.post(`/api/reviews/${id}/reinvestigate`, session, { approvalId, note: 'Look again' }).expect(403);
        await t.post(`/api/reviews/${id}/patches`, session, { approvalId }).expect(403);
      }
      const writer = await member('writer', 'write');
      expect(await approvalOf(id, writer)).toMatchObject({ canDecide: true, reason: null });
      await approve(id, approvalId, writer).expect(202);
      await reach('COMPLETED');
      expect((await publicationOf(id)).reviews).toMatchObject([{ publishedBy: { id: writer.id } }]);
    });

    it('hides everything from people who cannot see the repository', async () => {
      const { id, approvalId } = await waiting();
      const outsider = await t.createUser();
      const patch = `patches/${approvalId}`;
      for (const path of ['approval', 'verification', 'patches', 'publication']) {
        await t.get(`/api/reviews/${id}/${path}`, outsider).expect(404);
        await t.http().get(`/api/reviews/${id}/${path}`).expect(401);
      }
      const body = { approvalId, action: 'APPROVE' };
      await t.post(`/api/reviews/${id}/approval`, outsider, body).expect(404);
      await t.http().post(`/api/reviews/${id}/approval`).send(body).expect(401);
      for (const path of ['reject', 'reinvestigate', 'patches', `${patch}/approve`, `${patch}/reject`]) {
        await t.post(`/api/reviews/${id}/${path}`, outsider, path === 'reinvestigate' ? { approvalId, note: 'Look again' } : path.startsWith('patches/') ? {} : { approvalId }).expect(404);
        await t.http().post(`/api/reviews/${id}/${path}`).expect(401);
      }
      expect((await currentRun()).status).toBe('AWAITING_APPROVAL');
    });
  });
});
