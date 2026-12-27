import { SystemMetricsService } from '../src/modules/monitoring/system-metrics.service';
import { addBenchmarkRun, addRepository, addReview } from './support/analytics-data';
import { type Session, TestApp } from './support/test-app';

const PERIOD = 'from=2026-12-01&to=2026-12-04';
const at = (time: string) => new Date(`2026-12-${time}Z`);

/** Aggregates on real PostgreSQL. Every expected number follows from the few reviews below. */
describe('Analytics (integration)', () => {
  let t: TestApp;
  let admin: Session;
  let user: Session;
  let apiId: string;

  beforeAll(async () => {
    t = await TestApp.create();
    await t.reset();
    admin = await t.createUser('ADMIN');
    user = await t.createUser();
    const api = await addRepository(t.prisma, 'acme/api', [user.id]);
    const secret = await addRepository(t.prisma, 'acme/secret');
    apiId = api.id;
    const first = await addReview(t.prisma, api.id, {
      startedAt: at('01T10:00:00'),
      duration: 60_000,
      decisionTime: 3_600_000,
      findings: [
        { category: 'SQL_INJECTION', severity: 'CRITICAL', verified: true },
        { severity: 'CRITICAL' },
        { rejectionReason: 'VAGUE' },
        { rejectionReason: 'EXCLUDED_BY_PERSON' },
        { rejectionReason: 'SUPERSEDED' },
      ],
      calls: [
        { agentName: 'critic', inputTokens: 1_000, outputTokens: 200, estimatedCost: 0.01 },
        { agentName: 'planner', inputTokens: 500, outputTokens: 100, estimatedCost: 0.005 },
      ],
      steps: [{ agentName: 'planner', executionTime: 100 }, { agentName: 'critic', executionTime: 300 }, { agentName: 'critic', executionTime: 500, status: 'FAILED' }],
      sandbox: { status: 'COMPLETED', duration: 20_000 },
    });
    // The same pull request again, just before the end of the period.
    await addReview(t.prisma, api.id, { startedAt: at('03T23:59:59'), duration: 120_000, pullRequestId: first.pullRequestId, sandbox: { status: 'EXECUTION_FAILED', duration: 1_000 } });
    await addReview(t.prisma, api.id, { startedAt: at('02T00:00:00'), status: 'FAILED' });
    await addReview(t.prisma, api.id, { startedAt: at('04T00:00:00'), duration: 999_000 });
    await addReview(t.prisma, secret.id, {
      startedAt: at('02T12:00:00'),
      duration: 180_000,
      findings: [{}],
      calls: [{ inputTokens: 9_000, outputTokens: 1_000, estimatedCost: null }],
    });
  });
  afterAll(() => t.close());

  const read = async (path: string, session = user) => (await t.get(`/api/analytics/${path}`, session).expect(200)).body.data;

  it('summarizes the period, without the time that people took', async () => {
    expect(await read(`overview?${PERIOD}`)).toEqual({
      period: { from: '2026-12-01T00:00:00.000Z', to: '2026-12-04T00:00:00.000Z' },
      pullRequestsReviewed: 1,
      reviewsFinished: 2,
      reviewsFailed: 1,
      findings: 2,
      criticalVulnerabilities: 1,
      verifiedFindings: 1,
      averageReviewTime: 90_000,
      totalTokens: 1_800,
      estimatedCost: 0.015,
      agentFailureRate: 1 / 3,
      testExecutionSuccessRate: 0.5,
      benchmark: null,
    });
  });

  it('shows each person only their repositories, also from the cache', async () => {
    const all = await read(`overview?${PERIOD}`, admin);
    expect(all).toMatchObject({ pullRequestsReviewed: 2, findings: 3, averageReviewTime: 120_000, totalTokens: 11_800 });
    // One request used a model whose price is unknown.
    expect(all.estimatedCost).toBeNull();
    expect((await read(`overview?${PERIOD}`)).pullRequestsReviewed).toBe(1);
    expect((await read(`overview?${PERIOD}&repositoryId=${apiId}`, admin)).pullRequestsReviewed).toBe(1);
    const stranger = await t.createUser();
    expect(await read(`overview?${PERIOD}&repositoryId=${apiId}`, stranger)).toMatchObject({ pullRequestsReviewed: 0, averageReviewTime: null });
    expect((await t.get(`/api/analytics/review-history?${PERIOD}`, stranger)).body.meta.total).toBe(0);
  });

  it('reports latency by day, agent and sandbox', async () => {
    const latency = await read(`latency?${PERIOD}`);
    expect(latency).toMatchObject({ reviews: 2, average: 90_000, p50: 60_000, p95: 120_000, agentFailureRate: 1 / 3 });
    expect(latency.days).toEqual([
      { day: '2026-12-01', reviews: 1, average: 60_000, p50: 60_000, p95: 60_000 },
      { day: '2026-12-02', reviews: 0, average: null, p50: null, p95: null },
      { day: '2026-12-03', reviews: 1, average: 120_000, p50: 120_000, p95: 120_000 },
    ]);
    expect(latency.agents[0]).toEqual({ agentName: 'critic', steps: 2, failures: 1, average: 400, p95: 500 });
    expect(latency.sandbox).toEqual({ runs: 2, average: 10_500, p95: 20_000, total: 21_000, successRate: 0.5 });
  });

  it('reports token usage and cost', async () => {
    const usage = await read(`token-usage?${PERIOD}`);
    expect(usage).toMatchObject({ requests: 2, inputTokens: 1_500, outputTokens: 300, estimatedCost: 0.015, reviews: 1, averageInputTokens: 1_500, averageCost: 0.015 });
    expect(usage.days.map(({ inputTokens }: { inputTokens: number }) => inputTokens)).toEqual([1_500, 0, 0]);
    expect(usage.agents.map(({ name }: { name: string }) => name)).toEqual(['critic', 'planner']);
    expect(usage.models).toMatchObject([{ name: 'gemini-test', requests: 2 }]);
    expect(usage.evaluations).toMatchObject({ requests: 0, estimatedCost: 0 });
  });

  it('separates what the critic and what people rejected', async () => {
    const result = await read(`false-positives?${PERIOD}`);
    expect(result).toMatchObject({ accepted: 2, rejectedByCritic: 1, rejectedByPeople: 1, dismissalRate: 1 / 3, reviewsRejected: 0, benchmark: null });
    expect(result.reasons).toHaveLength(2);
    expect(result.categories[0]).toEqual({ category: 'LOGIC_BUG', accepted: 1, rejected: 2 });
  });

  it('lists the review history page by page', async () => {
    const { body } = await t.get(`/api/analytics/review-history?${PERIOD}&pageSize=2&sortOrder=asc`, user).expect(200);
    expect(body.meta).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(body.data[0]).toMatchObject({
      status: 'COMPLETED',
      repositoryFullName: 'acme/api',
      duration: 60_000,
      findings: 2,
      criticalFindings: 2,
      verifiedFindings: 1,
      tokens: 1_800,
      estimatedCost: 0.015,
      sandboxTime: 20_000,
    });
    expect(body.data[1]).toMatchObject({ status: 'FAILED', duration: null });
    const failed = await t.get(`/api/analytics/review-history?${PERIOD}&status=FAILED`, user).expect(200);
    expect(failed.body.meta.total).toBe(1);
  });

  it('reports accuracy only from complete benchmark runs', async () => {
    expect(await read(`accuracy?${PERIOD}`)).toMatchObject({ latest: null, history: [], categories: [] });
    const older = await addBenchmarkRun(t.prisma, { completedAt: at('01T09:00:00'), precision: 0.5 });
    const newer = await addBenchmarkRun(t.prisma, { completedAt: at('02T09:00:00') });
    await addBenchmarkRun(t.prisma, { completedAt: at('03T09:00:00'), groups: ['LOGIC'] });
    await addBenchmarkRun(t.prisma, { completedAt: at('03T10:00:00'), status: 'FAILED' });
    await addBenchmarkRun(t.prisma, { completedAt: at('03T11:00:00'), engine: 'STATIC_RULES', precision: 0.9 });
    // A different period, because the empty answer is still cached.
    const accuracy = await read('accuracy?from=2026-12-01T00:00:00Z&to=2026-12-04T00:00:00Z');
    expect(accuracy.latest.evaluationId).toBe(newer.id);
    expect(accuracy.history.map(({ evaluationId }: { evaluationId: string }) => evaluationId)).toEqual([older.id, newer.id]);
    const later = await read('accuracy?from=2026-12-10&to=2026-12-11');
    expect(later).toMatchObject({ history: [], latest: { evaluationId: newer.id } });
    expect((await read(`accuracy?${PERIOD}&engine=STATIC_RULES`)).latest.precision).toBe(0.9);
  });

  it('shows admins how the queues are doing', async () => {
    await t.app.get(SystemMetricsService).record();
    const { queues, history } = await read('system', admin);
    expect(queues).toHaveLength(4);
    expect(queues.every(({ workers }: { workers: number }) => workers >= 1)).toBe(true);
    expect(history.map(({ name }: { name: string }) => name)).toContain('ai-reviews.waiting');
    await t.get('/api/analytics/system', user).expect(403);
    const old = await t.prisma.systemMetric.create({ data: { metricName: 'old', metricValue: 1, recordedAt: new Date('2026-01-01') } });
    await t.app.get(SystemMetricsService).record();
    expect(await t.prisma.systemMetric.findUnique({ where: { id: old.id } })).toBeNull();
  });

  it('protects its routes and validates the period', async () => {
    for (const path of ['overview', 'accuracy', 'false-positives', 'latency', 'token-usage', 'review-history']) {
      await t.http().get(`/api/analytics/${path}`).expect(401);
      await t.get(`/api/analytics/${path}`, user).expect(200);
      await t.get(`/api/analytics/${path}?from=yesterday`, user).expect(400);
      await t.get(`/api/analytics/${path}?from=2026-12-04&to=2026-12-01`, user).expect(400);
      await t.get(`/api/analytics/${path}?from=2020-01-01&to=2026-12-01`, user).expect(400);
    }
    await t.get("/api/analytics/overview?repositoryId=' OR 1=1", user).expect(400);
    await t.get('/api/analytics/accuracy?engine=OPENAI', user).expect(400);
  });
});
