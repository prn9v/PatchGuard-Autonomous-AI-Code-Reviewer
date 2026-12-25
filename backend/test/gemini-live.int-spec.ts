import { addReviewablePullRequest, installation, INSTALLATION_ID, pullRequest, repository } from './support/fixtures';
import { TestApp } from './support/test-app';

const apiKey = process.env.TEST_GEMINI_API_KEY;
const model = process.env.TEST_GEMINI_MODEL;

/**
 * One small investigation with the real Gemini API. It costs tokens, so it runs
 * only when TEST_GEMINI_API_KEY and TEST_GEMINI_MODEL are set. GitHub stays local.
 */
(apiKey && model ? describe : describe.skip)('Gemini API (live)', () => {
  let t: TestApp;

  beforeAll(async () => {
    process.env.AI_MAX_ITERATIONS = '2';
    process.env.AI_MAX_TASKS = '4';
    process.env.AI_MAX_TOKENS_PER_REVIEW = '150000';
    t = await TestApp.create({ apiKey: apiKey!, model: model! });
    await t.reset();
  });
  afterAll(() => t.close());

  it('finds the seeded SQL injection and accepts only findings with evidence', async () => {
    const repo = repository(91, 'payments');
    t.github.installations.set(INSTALLATION_ID, installation);
    t.github.repositories.set(INSTALLATION_ID, [repo]);
    addReviewablePullRequest(t.github, pullRequest(repo, 7));
    await t
      .deliver('pull_request', { action: 'opened', number: 7, installation: { id: INSTALLATION_ID }, repository: repo })
      .expect(202);
    await t.settle();

    const finished = ['COMPLETED', 'FAILED'];
    let run = await t.prisma.reviewRun.findFirstOrThrow();
    for (const deadline = Date.now() + 280_000; !finished.includes(run.status) && Date.now() < deadline; ) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      run = await t.prisma.reviewRun.findFirstOrThrow();
    }
    expect({ status: run.status, reason: run.failureReason }).toEqual({ status: 'COMPLETED', reason: null });

    const accepted = await t.prisma.finding.findMany({ where: { status: 'ACCEPTED' } });
    expect(accepted.map(({ category }) => category)).toContain('SQL_INJECTION');
    for (const finding of accepted) expect(finding.evidence).not.toEqual([]);

    const logs = await t.prisma.agentExecutionLog.findMany();
    expect(new Set(logs.map(({ agentName }) => agentName)).size).toBe(5);
    expect(logs.reduce((sum, { inputTokens }) => sum + inputTokens, 0)).toBeGreaterThan(0);
  }, 300_000);
});
