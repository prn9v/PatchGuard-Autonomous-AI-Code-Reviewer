import type { AddressInfo } from 'node:net';
import type { ReviewRunStatus } from '@prisma/client';
import { CheckpointService } from '../src/modules/ai/checkpoint/checkpoint.service';
import { ReviewRecoveryService } from '../src/modules/ai/review-recovery.service';
import { FakeGemini, HAPPY_PATH, idsIn, verdict } from './support/fake-gemini';
import { addReviewablePullRequest, installation, INSTALLATION_ID, pullRequest, repository, sha } from './support/fixtures';
import { GUARD, SERVICE, sqlInjection } from './support/payment-repo';
import { type GeminiSettings, type Session, TestApp } from './support/test-app';

/** Investigations on real PostgreSQL and Redis. GitHub and Gemini are local HTTP servers. */
describe('AI investigations (integration)', () => {
  const gemini = new FakeGemini();
  const repo = repository(81, 'payments');
  let settings: GeminiSettings;
  let t: TestApp;
  let admin: Session;

  beforeAll(async () => {
    settings = { apiKey: 'test-gemini-key', model: 'gemini-test', apiUrl: await gemini.start() };
    t = await TestApp.create(settings);
  });
  beforeEach(async () => {
    await t.reviewQueue.drain(true);
    await t.reset();
    gemini.reset();
    seedGithub();
    admin = await t.createUser('ADMIN');
  });
  afterAll(async () => {
    await t.close();
    await gemini.stop();
  });

  const seedGithub = () => {
    t.github.installations.set(INSTALLATION_ID, installation);
    t.github.repositories.set(INSTALLATION_ID, [repo]);
    addReviewablePullRequest(t.github, pullRequest(repo, 7));
  };
  const deliver = async (action = 'opened') => {
    await t
      .deliver('pull_request', { action, number: 7, installation: { id: INSTALLATION_ID }, repository: repo })
      .expect(202);
    await t.settle();
  };
  const currentRun = async () => {
    const pull = await t.prisma.pullRequest.findFirstOrThrow({ include: { currentReviewRun: true } });
    return { ...pull.currentReviewRun!, pullId: pull.id };
  };
  const until = async <T>(read: () => Promise<T> | T, done: (value: T) => boolean, what: string): Promise<T> => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const value = await read();
      if (done(value)) return value;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(await read(), (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v))}`);
  };
  const reach = (status: ReviewRunStatus) => until(currentRun, (run) => run.status === status, status);
  const checkpointsOf = async (threadId: string | null) => {
    const rows = await t.prisma.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM langgraph.checkpoints WHERE thread_id = ${threadId}`;
    return rows[0]!.count;
  };
  /** Holds an agent's answer back until `release` is called. */
  const hold = (role: 'planner' | 'generator' | 'critic') => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    gemini.replies[role] = async (call) => {
      await gate;
      return HAPPY_PATH[role](call);
    };
    return () => release();
  };

  it('investigates a pull request from webhook to stored findings', async () => {
    gemini.replies.generator = (call) => ({
      ...(HAPPY_PATH.generator(call)),
      findings: [
        ...(HAPPY_PATH.generator(call) as { findings: object[] }).findings,
        ...(call.prompt.includes('SQL text is built') ? [sqlInjection(), sqlInjection({ filePath: 'src/imagined.ts' })] : []),
      ],
    });
    await deliver();
    const run = await reach('AWAITING_APPROVAL');
    expect(run).toMatchObject({ totalFindings: 2, failureReason: null, attempt: 1 });
    expect(run.summary).toContain('2 findings: 2 high');

    const { body } = await t.get(`/api/reviews/${run.id}/findings`, admin).expect(200);
    expect(body.meta.total).toBe(2);
    expect(body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          category: 'SQL_INJECTION',
          verificationStatus: 'CONFIRMED',
          filePath: SERVICE,
          lineNumber: 10,
          impact: 'An attacker can change any payment.',
          evidence: [expect.objectContaining({ startLine: 10, source: 'HEAD' })],
        }),
        expect.objectContaining({ category: 'PAYMENT_STATE_TRANSITION', verificationStatus: 'POTENTIAL' }),
      ]),
    );
    const rejected = await t.get(`/api/reviews/${run.id}/findings?status=REJECTED`, admin).expect(200);
    // Both hypotheses reported the same defect, and the same file that does not exist.
    const reasons = rejected.body.data.map((finding: { rejectionReason: string }) => finding.rejectionReason);
    expect(reasons.sort()).toEqual(['DUPLICATE', 'UNKNOWN_FILE', 'UNKNOWN_FILE']);
    const filtered = await t.get(`/api/reviews/${run.id}/findings?category=SQL_INJECTION&severity=LOW`, admin).expect(200);
    expect(filtered.body.data).toEqual([]);

    const investigation = await t.get(`/api/reviews/${run.id}/investigation`, admin).expect(200);
    expect(investigation.body.data).toMatchObject({
      status: 'AWAITING_APPROVAL',
      findings: { accepted: 2, rejected: 3, candidates: 0 },
      progress: { stage: 'AWAITING_APPROVAL', iteration: 1, relatedTests: ['test/payments/payment.service.spec.ts'] },
    });
    const { tokenUsage, history, tasks } = investigation.body.data;
    expect(tokenUsage.inputTokens).toBe(gemini.calls.length * 100);
    expect(tasks.every(({ status }: { status: string }) => status === 'COMPLETED')).toBe(true);
    expect(history.map(({ action }: { action: string }) => action)).toEqual(
      expect.arrayContaining([
        'review_started',
        'diff_analysis_started',
        'code_exploration_started',
        'risk_detected',
        'finding_generated',
        'finding_accepted',
        'finding_rejected',
        'verification_completed',
        'approval_requested',
      ]),
    );

    const logs = await t.get(`/api/reviews/${run.id}/logs?sortOrder=asc`, admin).expect(200);
    expect(logs.body.data.map(({ agentName, model }: { agentName: string; model: string }) => [agentName, model])).toEqual([
      ['Diff & Context Planner', 'gemini-test'],
      ['Code & Symbol Explorer', null],
      ['Risk Classifier', 'gemini-test'],
      ['AI Finding Generator', 'gemini-test'],
      ['Finding Critic', 'gemini-test'],
      ['SandboxedVerifier', null],
    ]);
    // Checkpoints are in their own schema, and no prompt contains the .env file.
    expect(await checkpointsOf(run.threadId)).toBeGreaterThan(5);
    expect(gemini.calls.every(({ prompt }) => !prompt.includes('SECRET=1'))).toBe(true);
  });

  it('looks at more code when the critic cannot decide', async () => {
    gemini.replies.critic = ({ prompt }) => ({
      reviews: idsIn(prompt, 'findingId').map((id) =>
        gemini.countOf('critic') === 1
          ? verdict(id, { verdict: 'UNCERTAIN', contextRequests: [{ symbol: 'JwtGuard', filePath: GUARD, reason: 'May block repeats' }] })
          : verdict(id),
      ),
    });
    await deliver();
    const run = await reach('AWAITING_APPROVAL');
    expect(run.totalFindings).toBe(1);
    expect(gemini.countOf('critic')).toBe(2);
    expect(gemini.calls.at(-1)?.prompt).toContain(`requested: JwtGuard in ${GUARD}`);
    const tasks = await t.prisma.investigationTask.findMany({ where: { iteration: 2 } });
    expect(tasks).toMatchObject([{ status: 'COMPLETED', reason: 'May block repeats' }]);
  });

  it('finishes at once when no code changed', async () => {
    t.github.pulls.get('acme/payments#7')!.files = [
      { filename: 'README.md', status: 'modified', additions: 1, deletions: 0, changes: 1, patch: '@@ -0,0 +1 @@\n+hi' },
    ];
    await deliver();
    expect(await reach('COMPLETED')).toMatchObject({ totalFindings: 0 });
    expect(gemini.calls).toHaveLength(0);
  });

  it('continues after a crash with the step that was interrupted', async () => {
    const release = hold('generator');
    await deliver();
    await until(() => gemini.countOf('generator'), (count) => count > 0, 'the generator');
    const before = await currentRun();
    expect(await checkpointsOf(before.threadId)).toBeGreaterThan(3);

    // Another process with a new queue connection takes over, as after a restart.
    await t.close();
    release();
    gemini.replies = { ...HAPPY_PATH };
    t = await TestApp.create(settings);
    seedGithub();
    const recovered = t.app.get(ReviewRecoveryService);
    await recovered.recover();

    const after = await reach('AWAITING_APPROVAL');
    expect(after).toMatchObject({ id: before.id, threadId: before.threadId, totalFindings: 1 });
    expect(after.attempt).toBeGreaterThan(before.attempt);
    // Planning and classification were not paid for twice.
    expect(gemini.countOf('planner')).toBe(1);
    expect(gemini.countOf('classifier')).toBe(1);
    expect(await t.prisma.finding.count()).toBe(1);
    const history = await t.prisma.investigationHistory.findMany({ where: { action: 'review_resumed' } });
    expect(history).toHaveLength(1);
  });

  it('fails with a reason and can be started again from its checkpoint', async () => {
    gemini.replies.critic = () => ({ status: 403, body: { error: { message: 'Permission denied for key' } } });
    await deliver();
    const failed = await reach('FAILED');
    expect(failed.failureReason).toBe('Gemini rejected the API key. Check GEMINI_API_KEY and its permissions.');
    const logs = await t.prisma.agentExecutionLog.findMany({ where: { status: 'FAILED' } });
    expect(logs).toMatchObject([{ agentName: 'Finding Critic' }]);

    gemini.replies.critic = HAPPY_PATH.critic;
    const { body } = await t.post(`/api/reviews/${failed.pullId}/start`, admin).expect(202);
    expect(body.data).toMatchObject({ id: failed.id, failureReason: null });
    expect(await reach('AWAITING_APPROVAL')).toMatchObject({ totalFindings: 1 });
    expect(gemini.countOf('planner')).toBe(1);
  });

  it('reviews a finished commit again only on request', async () => {
    await deliver();
    const first = await reach('AWAITING_APPROVAL');
    await t.post(`/api/reviews/${first.pullId}/start`, admin).expect(409);
    await t.post(`/api/reviews/${first.pullId}/start`, admin, { restart: true }).expect(202);
    const second = await until(currentRun, (run) => run.status === 'AWAITING_APPROVAL' && run.attempt === 2, 'the second review');
    expect(second.threadId).not.toBe(first.threadId);
    expect(gemini.countOf('planner')).toBe(2);
    expect(await t.prisma.finding.count()).toBe(1);
  });

  it('cancels a running review and stores nothing afterwards', async () => {
    const release = hold('generator');
    await deliver();
    await until(() => gemini.countOf('generator'), (count) => count > 0, 'the generator');
    const { id, pullId } = await currentRun();
    await t.post(`/api/reviews/${id}/cancel`, admin).expect(200);
    await until(() => gemini.aborted, (count) => count > 0, 'the Gemini request to end');
    release();
    await t.post(`/api/reviews/${id}/cancel`, admin).expect(409);
    expect(await currentRun()).toMatchObject({ status: 'CANCELLED', cancelledByUser: true });
    expect(await t.prisma.finding.count()).toBe(0);

    // A late webhook for the same commit does not bring it back. A person can.
    await deliver('synchronize');
    expect((await currentRun()).status).toBe('CANCELLED');
    gemini.replies = { ...HAPPY_PATH };
    await until(async () => (await t.reviewQueue.getActiveCount()), (count) => count === 0, 'the worker');
    await t.post(`/api/reviews/${pullId}/start`, admin).expect(202);
    await reach('AWAITING_APPROVAL');
  });

  it('stops when a new commit arrives and reviews that one instead', async () => {
    const release = hold('planner');
    await deliver();
    await until(() => gemini.countOf('planner'), (count) => count > 0, 'the planner');
    const old = await currentRun();
    addReviewablePullRequest(
      t.github,
      pullRequest(repo, 7, { head: { ref: 'feature-7', sha: sha('b') }, updated_at: '2026-12-02T10:00:00Z' }),
    );
    gemini.replies = { ...HAPPY_PATH };
    await deliver('synchronize');
    const current = await reach('AWAITING_APPROVAL');
    release();
    expect(current.commitSha).toBe(sha('b'));
    expect((await t.prisma.reviewRun.findUniqueOrThrow({ where: { id: old.id } })).status).toBe('CANCELLED');
  });

  /** Ends a review that waits for a person. */
  const reject = async (reviewId: string) => {
    const { body } = await t.get(`/api/reviews/${reviewId}/approval`, admin).expect(200);
    await t.post(`/api/reviews/${reviewId}/reject`, admin, { approvalId: body.data.current.id }).expect(202);
  };

  it('removes the checkpoints of completed reviews, and only of those', async () => {
    await deliver();
    const run = await reach('AWAITING_APPROVAL');
    await t.app.get(ReviewRecoveryService).recover();
    expect(await checkpointsOf(run.threadId)).toBeGreaterThan(5);
    await reject(run.id);
    await reach('COMPLETED');
    await t.app.get(ReviewRecoveryService).recover();
    expect(await checkpointsOf(run.threadId)).toBe(0);
    expect((await currentRun()).threadId).toBeNull();
  });

  it('keeps the checkpoint tables separate and creates them safely in parallel', async () => {
    await Promise.all([1, 2, 3].map(() => t.app.get(CheckpointService).saver()));
    const tables = await t.prisma.$queryRaw<{ schema: string }[]>`
      SELECT DISTINCT table_schema AS schema FROM information_schema.tables WHERE table_name LIKE 'checkpoint%'`;
    expect(tables).toEqual([{ schema: 'langgraph' }]);
  });

  it('hides investigations from people without access to the repository', async () => {
    await deliver();
    const run = await reach('AWAITING_APPROVAL');
    const outsider = await t.createUser();
    for (const path of ['findings', 'investigation', 'logs', 'stream']) {
      await t.get(`/api/reviews/${run.id}/${path}`, outsider).expect(404);
      await t.http().get(`/api/reviews/${run.id}/${path}`).expect(401);
    }
    await t.get('/api/reviews/not-an-id/stream', admin).expect(400);
    await t.post(`/api/reviews/${run.pullId}/start`, outsider).expect(404);
    await t.post(`/api/reviews/${run.id}/cancel`, outsider).expect(404);
  });

  describe('live stream', () => {
    interface Message {
      id?: string;
      event: string;
      data: { action?: string; status?: string };
    }
    /** Reads events until `stop` says so, or the server ends the stream. */
    const read = async (reviewId: string, stop: (message: Message) => boolean = () => false, lastEventId?: string) => {
      if (!t.app.getHttpServer().listening) await t.app.listen(0);
      const { port } = t.app.getHttpServer().address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/api/reviews/${reviewId}/stream`, {
        headers: { Authorization: `Bearer ${admin.token}`, ...(lastEventId ? { 'Last-Event-ID': lastEventId } : {}) },
      });
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      const messages: Message[] = [];
      let buffer = '';
      const decoder = new TextDecoder();
      for await (const chunk of response.body!) {
        buffer += decoder.decode(chunk, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop()!;
        for (const block of blocks) {
          const fields = Object.fromEntries(block.trim().split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
          if (!fields.event) continue;
          const message = { id: fields.id, event: fields.event, data: JSON.parse(fields.data!) };
          messages.push(message);
          if (stop(message)) {
            // Leaving the loop closes the connection.
            return messages;
          }
        }
      }
      return messages;
    };

    it('sends events while the review runs, and the missed ones after a reconnect', async () => {
      const release = hold('generator');
      await deliver();
      const { id } = await currentRun();
      const first = await read(id, ({ event }) => event === 'code_exploration_started');
      expect(first.map(({ event }) => event)).toEqual(expect.arrayContaining(['review_started', 'diff_analysis_started']));

      const lastSeen = first.at(-1)!.id!;
      const rest = read(id, undefined, lastSeen);
      release();
      // The stream stays open while the review waits.
      await reach('AWAITING_APPROVAL');
      await reject(id);
      const second = await rest;
      const events = second.map(({ event }) => event).filter((event) => event !== 'heartbeat');
      expect(events).toEqual(expect.arrayContaining(['finding_generated', 'finding_accepted', 'approval_requested', 'investigation_completed']));
      expect(events.at(-1)).toBe('stream_end');
      expect(second.at(-1)!.data).toEqual({ status: 'COMPLETED' });

      const all = [...first, ...second];
      expect(all.map(({ id }) => Number(id))).toEqual(all.map(({ id }) => Number(id)).sort((a, b) => a - b));
      const ids = all.filter(({ event }) => !['heartbeat', 'stream_end'].includes(event)).map(({ id }) => id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toHaveLength(await t.prisma.investigationHistory.count({ where: { reviewRunId: id } }));
    });

    it('ends when the review is cancelled', async () => {
      const release = hold('planner');
      await deliver();
      const { id } = await currentRun();
      const messages = read(id);
      await until(() => gemini.countOf('planner'), (count) => count > 0, 'the planner');
      await t.post(`/api/reviews/${id}/cancel`, admin).expect(200);
      expect((await messages).slice(-2).map(({ event }) => event)).toEqual(['review_cancelled', 'stream_end']);
      release();
    });
  });
});
