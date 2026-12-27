import { loadBenchmark } from '../src/modules/evaluation/benchmark/fixture';
import { EvaluationQueueService } from '../src/modules/evaluation/evaluation-queue.service';
import { FakeGemini } from './support/fake-gemini';
import { type Session, TestApp } from './support/test-app';
import { until } from './support/until';

const URL = '/api/evaluations';

/** Evaluations on real PostgreSQL and Redis. Gemini is a local HTTP server with scripted answers, so no number here says anything about its accuracy. */
describe('Evaluations (integration)', () => {
  const gemini = new FakeGemini();
  const { fixtures, version } = loadBenchmark();
  const logic = fixtures.filter(({ group }) => group === 'LOGIC');
  const target = logic.find(({ fixtureId }) => fixtureId === 'logic-null-handling')!;
  let t: TestApp;
  let admin: Session;
  let user: Session;

  beforeAll(async () => {
    t = await TestApp.create({ apiKey: 'test-gemini-key', model: 'gemini-3.1-flash-lite', apiUrl: await gemini.start() });
  });
  beforeEach(async () => {
    await t.reset();
    gemini.reset();
    findOnlyTheTarget();
    admin = await t.createUser('ADMIN');
    user = await t.createUser();
  });
  afterAll(async () => {
    await t.close();
    await gemini.stop();
  });

  /** One task for each pull request. Only the bug of `target` is reported. */
  const findOnlyTheTarget = () => {
    gemini.replies.planner = ({ prompt }) => {
      const fixture = logic.find(({ changedFiles }) => prompt.includes(changedFiles[0]!))!;
      return {
        tasks: [{ filePath: fixture.changedFiles[0], symbol: '', riskCategory: 'BUSINESS_LOGIC', hypothesis: 'It may be wrong', priority: 'HIGH', reason: 'It changed' }],
      };
    };
    gemini.replies.generator = ({ prompt }) => {
      const [bug] = target.expectedFindings;
      const quote = target.headFiles.get(bug!.filePath)!.split('\n')[bug!.startLine - 1]!.trim();
      const finding = {
        title: bug!.title,
        category: bug!.category,
        severity: bug!.severity,
        assessment: 'CONFIRMED',
        filePath: bug!.filePath,
        lineNumber: bug!.startLine,
        endLine: bug!.startLine,
        description: bug!.description,
        evidence: [{ filePath: bug!.filePath, startLine: bug!.startLine, endLine: bug!.startLine, quote, source: 'HEAD' }],
        impact: bug!.concepts.map(([word]) => word).join(' '),
        suggestedFix: 'Check for null first.',
        confidence: 0.9,
        relatedSymbols: [],
      };
      return { findings: prompt.includes(quote) ? [finding] : [], contextRequests: [], conclusion: 'Done' };
    };
  };
  const start = async (body: object) => (await t.post(`${URL}/run`, admin, body).expect(202)).body.data as { id: string };
  const read = async (id: string) => (await t.get(`${URL}/${id}`, user).expect(200)).body.data;
  const reach = (id: string, status: string) => until(() => read(id), (run) => run.status === status, status);

  it('evaluates the agents and stores results, usage and aggregates', async () => {
    const { id } = await start({ groups: ['LOGIC'] });
    const run = await reach(id, 'COMPLETED');
    expect(run).toMatchObject({
      engine: 'GEMINI',
      model: 'gemini-3.1-flash-lite',
      datasetVersion: version,
      totalFixtures: logic.length,
      completedFixtures: logic.length,
      passedFixtures: 1,
      precision: 1,
      recall: 1 / logic.length,
      falsePositiveRate: null,
    });
    expect(run.metrics).toMatchObject({ truePositives: 1, falseNegatives: logic.length - 1, agentFailureRate: 0, failedFixtures: 0 });

    const { body } = await t.get(`${URL}/${id}/results?pageSize=100`, user).expect(200);
    expect(body.meta.total).toBe(logic.length);
    const result = body.data.find(({ fixtureId }: { fixtureId: string }) => fixtureId === target.fixtureId);
    expect(result).toMatchObject({ passed: true, precision: 1, recall: 1 });
    expect(result.findings[0]).toMatchObject({ outcome: 'TRUE_POSITIVE', decidedBy: 'RULES' });
    expect(result.expected[0]).toMatchObject({ found: true, startLine: target.expectedLine });
    expect(JSON.stringify(result)).not.toContain('concepts":[');

    const usage = await t.prisma.lLMUsageLog.findMany({ where: { evaluationRunId: id } });
    expect(usage).toHaveLength(gemini.calls.length);
    expect(usage.every(({ provider, reviewRunId }) => provider === 'GEMINI' && reviewRunId === null)).toBe(true);
    expect(run.metrics.totalTokens).toBe(usage.reduce((sum, { inputTokens, outputTokens }) => sum + inputTokens + outputTokens, 0));
    expect(run.metrics.estimatedCost).toBeCloseTo(usage.reduce((sum, { estimatedCost }) => sum + Number(estimatedCost), 0), 8);

    const list = await t.get(`${URL}?engine=GEMINI&status=COMPLETED`, user).expect(200);
    expect(list.body.data).toMatchObject([{ id, passedFixtures: 1 }]);
    const failed = await t.get(`${URL}/${id}/results?passed=false&group=LOGIC`, user).expect(200);
    expect(failed.body.meta.total).toBe(logic.length - 1);
  });

  it('never shows the expected bugs to Gemini', async () => {
    const { id } = await start({ groups: ['LOGIC'] });
    await reach(id, 'COMPLETED');
    // The later steps repeat what the generator found, so only its input counts.
    const prompts = gemini.calls.filter(({ role }) => role === 'planner' || role === 'generator').map(({ prompt }) => prompt).join('\n');
    for (const { documentation, fixtureId, injectedBugCategory, expectedFindings } of logic) {
      for (const secret of [documentation, fixtureId, injectedBugCategory!, expectedFindings[0]!.description]) expect(prompts).not.toContain(secret);
    }
  });

  it('runs the static rules over the whole benchmark without Gemini', async () => {
    const { id } = await start({ engine: 'STATIC_RULES' });
    const run = await reach(id, 'COMPLETED');
    expect(gemini.calls).toHaveLength(0);
    expect(run).toMatchObject({ model: null, completedFixtures: fixtures.length });
    expect(run.metrics).toMatchObject({ failedFixtures: 0, estimatedCost: 0, totalTokens: 0 });
    expect(run.falsePositiveRate).not.toBeNull();
  });

  it('counts a fixture whose review fails without including it in the accuracy', async () => {
    const other = logic.find((fixture) => fixture !== target)!;
    const { planner } = gemini.replies;
    gemini.replies.planner = (call) => (call.prompt.includes(other.changedFiles[0]!) ? { text: 'not json' } : planner(call));
    const { id } = await start({ groups: ['LOGIC'] });
    const run = await reach(id, 'COMPLETED');
    expect(run.metrics).toMatchObject({ failedFixtures: 1, measuredFixtures: logic.length - 1, falseNegatives: logic.length - 2 });
    expect(run.metrics.agentFailureRate).toBeGreaterThan(0);
  });

  it('ends the whole run when Gemini rejects the key, without publishing any accuracy', async () => {
    gemini.replies.planner = () => ({ status: 403, body: { error: { code: 403, message: 'Permission denied' } } });
    const { id } = await start({ groups: ['LOGIC'] });
    const run = await reach(id, 'FAILED');
    expect(run).toMatchObject({ precision: null, recall: null, completedFixtures: 0 });
    expect(run.failureReason).toContain('API key');
  });

  it('uses the judge only after it proved itself on labelled pairs', async () => {
    gemini.replies.judge = () => ({ same: true, reason: 'Always yes' });
    const { id } = await start({ groups: ['LOGIC'], useJudge: true });
    const run = await reach(id, 'COMPLETED');
    expect(run.judgeEnabled).toBe(true);
    expect(run.judgeAccuracy).toBeLessThan(0.9);
    expect(run.metrics.rulesOnly.recall).toBe(run.recall);
  });

  it('allows one run at a time, cancels it, and continues an interrupted one', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { planner } = gemini.replies;
    gemini.replies.planner = async (call) => {
      if (gemini.countOf('planner') > 1) await gate;
      return planner(call);
    };
    const { id } = await start({ groups: ['LOGIC'] });
    await until(() => read(id), ({ completedFixtures }) => completedFixtures === 1, 'the first fixture');
    await t.post(`${URL}/run`, admin, { engine: 'STATIC_RULES' }).expect(409);
    const cancelled = await t.post(`${URL}/${id}/cancel`, admin).expect(200);
    expect(cancelled.body.data).toMatchObject({ status: 'CANCELLED', precision: null });
    await t.post(`${URL}/${id}/cancel`, admin).expect(409);
    await until(() => gemini.aborted, (aborted) => aborted > 0, 'the running request to stop');
    release();

    // As after a crash: the row says RUNNING and one result exists.
    await t.prisma.evaluationRun.update({ where: { id }, data: { status: 'RUNNING', completedAt: null } });
    const before = gemini.countOf('planner');
    await until(
      async () => {
        await t.app.get(EvaluationQueueService).enqueue(id);
        return read(id);
      },
      ({ status }) => status === 'COMPLETED',
      'the continued run',
    );
    expect(gemini.countOf('planner') - before).toBe(logic.length - 1);
  });

  it('protects its routes and validates input', async () => {
    await t.http().get(URL).expect(401);
    await t.post(`${URL}/run`, user).expect(403);
    await t.post(`${URL}/run`, admin, { engine: 'OPENAI' }).expect(400);
    await t.post(`${URL}/run`, admin, { groups: ['LOGIC', 'LOGIC'] }).expect(400);
    await t.get(`${URL}/not-a-uuid`, user).expect(400);
    await t.get(`${URL}/${crypto.randomUUID()}`, user).expect(404);
    await t.get(`${URL}/${crypto.randomUUID()}/results`, user).expect(404);
    const { body } = await t.get(`${URL}/dataset`, user).expect(200);
    expect(body.data).toMatchObject({ version, geminiConfigured: true });
    expect(body.data.fixtures).toHaveLength(fixtures.length);
    expect(body.data.fixtures[0]).toMatchObject({ headCommit: expect.stringMatching(/^[0-9a-f]{40}$/) });
  });
});
