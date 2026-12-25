import { contextWith, emptyState, LIMITS, readerFor, step } from '../../../../test/support/agent-harness';
import { idsIn, verdict } from '../../../../test/support/fake-gemini';
import {
  CONTROLLER,
  DB,
  doubleCharge,
  FILES,
  GATEWAY,
  GUARD,
  PLAN,
  SERVICE,
  sqlInjection,
  STORED_FILES,
  TEST,
} from '../../../../test/support/payment-repo';
import type { PatchGuardState } from '../state/patchguard.state';
import { CodeExplorerAgent } from './code-explorer.agent';
import { DiffPlannerAgent } from './diff-planner.agent';
import { FindingCriticAgent } from './finding-critic.agent';
import { FindingGeneratorAgent, TASKS_PER_STEP } from './finding-generator.agent';
import { RiskClassifierAgent } from './risk-classifier.agent';

const planned = async () => (await step(new DiffPlannerAgent(), emptyState(), contextWith([PLAN]).context)).state;
const explored = async () => (await step(new CodeExplorerAgent(), await planned(), contextWith([]).context)).state;
const report = (findings: object[], contextRequests: object[] = []) => ({ findings, contextRequests, conclusion: '' });
const generated = async (...findings: object[]) => {
  const state = await explored();
  state.investigationTasks = [state.investigationTasks.find(({ riskCategory }) => riskCategory === 'PAYMENTS')!];
  return (await step(new FindingGeneratorAgent(), state, contextWith([report(findings)]).context)).state;
};

describe('Diff & Context Planner', () => {
  it('finds the changed files, symbols and risks and plans tasks', async () => {
    const { context, generate } = contextWith([PLAN]);
    const { state } = await step(new DiffPlannerAgent(), emptyState(), context);
    expect(state.changedFiles).toMatchObject([
      { filePath: SERVICE, language: 'typescript', imports: ['../db', './gateway'], skipReason: null },
      { filePath: 'README.md', skipReason: 'Not code' },
    ]);
    expect(state.detectedSymbols).toMatchObject([{ qualifiedName: 'PaymentService.processPayment', change: 'MODIFIED', startLine: 7, endLine: 12 }]);
    expect(state.riskCategories.map(({ category }) => category)).toEqual(expect.arrayContaining(['PAYMENTS', 'DATABASE']));
    expect(state.investigationTasks).toMatchObject([
      // Added by a static rule, although the model did not plan it.
      { symbol: 'PaymentService.processPayment', riskCategory: 'DATABASE', priority: 'HIGH' },
      { symbol: 'PaymentService.processPayment', riskCategory: 'PAYMENTS', priority: 'HIGH', status: 'PENDING' },
    ]);
    const { prompt } = generate.mock.calls[0][0];
    expect(prompt).toContain('Already processed');
    expect(prompt).not.toContain('# Payments');
  });

  it('drops tasks for files that did not change and unknown symbols', async () => {
    const tasks = [
      { ...PLAN.tasks[0], filePath: GATEWAY },
      { ...PLAN.tasks[0], symbol: 'inventedFunction' },
    ];
    const { state } = await step(new DiffPlannerAgent(), emptyState(), contextWith([{ tasks }]).context);
    const fromModel = state.investigationTasks.filter(({ riskCategory }) => riskCategory === 'PAYMENTS');
    expect(fromModel).toMatchObject([{ filePath: SERVICE, symbol: null }]);
  });

  it('does not ask Gemini about a pull request without code', async () => {
    const { context, generate } = contextWith([], {
      pullRequest: {
        title: 'Docs',
        description: null,
        files: [STORED_FILES[1]!, { ...STORED_FILES[0]!, filename: 'package-lock.json' }, { ...STORED_FILES[0]!, patch: null }],
      },
    });
    const { state } = await step(new DiffPlannerAgent(), emptyState(), context);
    expect(state.investigationTasks).toEqual([]);
    expect(state.changedFiles.map(({ skipReason }) => skipReason).sort()).toEqual(['Generated file', 'GitHub provides no text diff', 'Not code']);
    expect(generate).not.toHaveBeenCalled();
  });

  it('notices functions that were removed', async () => {
    const patch = '@@ -1,4 +1,1 @@\n-export async function refund(id: string) {\n-  return undo(id);\n-}\n export async function charge(amount: number) {';
    const file = { ...STORED_FILES[0]!, filename: GATEWAY, patch };
    const { context } = contextWith([{ tasks: [] }], { pullRequest: { title: '', description: null, files: [file] } });
    const { state } = await step(new DiffPlannerAgent(), emptyState(), context);
    expect(state.detectedSymbols).toContainEqual(expect.objectContaining({ name: 'refund', change: 'REMOVED' }));
  });

  it('keeps to the limits for files and tasks', async () => {
    const files = [1, 2, 3].map((n) => ({ ...STORED_FILES[0]!, filename: `src/f${n}.go`, additions: n }));
    const tasks = files.map(({ filename }) => ({ ...PLAN.tasks[0], filePath: filename, symbol: '' }));
    const { context } = contextWith([{ tasks }], {
      pullRequest: { title: '', description: null, files },
      limits: { ...LIMITS, maxChangedFiles: 2, maxTasks: 1 },
    });
    const { state } = await step(new DiffPlannerAgent(), emptyState(), context);
    expect(state.changedFiles.map(({ filePath, skipReason }) => [filePath, skipReason])).toEqual([
      ['src/f3.go', null],
      ['src/f2.go', null],
      ['src/f1.go', 'Over the limit of files per review'],
    ]);
    expect(state.investigationTasks).toHaveLength(1);
  });
});

describe('Code & Symbol Explorer', () => {
  const relations = (state: PatchGuardState) => state.relevantFunctions.map(({ relation, name, filePath }) => [relation, name, filePath]);

  it('collects callers, callees, their guard and tests without a model', async () => {
    const state = await explored();
    expect(relations(state)).toEqual(
      expect.arrayContaining([
        ['changed', 'PaymentService.processPayment', SERVICE],
        ['callee', 'charge', GATEWAY],
        // Found through the type of the constructor parameter.
        ['callee', 'Db.find', DB],
        ['callee', 'Db.query', DB],
        // Two calls away: charge() calls post().
        ['callee', 'post', GATEWAY],
        ['caller', 'PaymentController.process', CONTROLLER],
        ['test', 'payment.service.spec.ts', TEST],
      ]),
    );
    expect(state.relatedTests).toEqual([TEST]);
    expect(state.investigationTasks.every(({ status }) => status === 'EXPLORED')).toBe(true);
    // Only positions are kept in the state, not the code.
    expect(JSON.stringify(state.relevantFunctions)).not.toContain('fetch(');
  });

  it('stops at the depth and file limits', async () => {
    const state = await planned();
    const shallow = await step(new CodeExplorerAgent(), state, contextWith([], { limits: { ...LIMITS, maxDepth: 1 } }).context);
    expect(relations(shallow.state)).not.toContainEqual(['callee', 'post', GATEWAY]);
    const { reader } = readerFor(FILES, [SERVICE], { maxExploredFiles: 1 });
    const few = await step(new CodeExplorerAgent(), state, contextWith([], { reader }).context);
    expect(few.state.exploredFiles.length).toBeLessThanOrEqual(2);
    expect(few.result.output).toContain('A file limit was reached');
  });

  it('collects the guard of a changed route', async () => {
    const patch = "@@ -10,1 +10,1 @@\n-    return this.payments.run(id);\n+    return this.payments.processPayment(id);";
    const file = { ...STORED_FILES[0]!, filename: CONTROLLER, patch: patch.replace(/10,1/g, '11,1') };
    const plan = { tasks: [{ ...PLAN.tasks[0], filePath: CONTROLLER, symbol: 'process', riskCategory: 'AUTHENTICATION_AUTHORIZATION' }] };
    const pullRequest = { title: '', description: null, files: [file] };
    const first = await step(new DiffPlannerAgent(), emptyState(), contextWith([plan], { pullRequest }).context);
    expect(first.state.changedFiles[0]?.routes).toEqual(['POST /payments/:id/process']);
    const { state } = await step(new CodeExplorerAgent(), first.state, contextWith([], { pullRequest }).context);
    expect(relations(state)).toContainEqual(['middleware', 'JwtGuard', GUARD]);
  });

  it('answers requests for a symbol, and ignores what does not exist', async () => {
    const state = await planned();
    state.investigationTasks = [
      {
        ...state.investigationTasks[0]!,
        requests: [
          { symbol: 'JwtGuard.canActivate', filePath: GUARD, reason: '' },
          { symbol: 'nothing', filePath: 'src/none.ts', reason: '' },
          { symbol: '', filePath: '.env', reason: '' },
        ],
      },
    ];
    const result = await step(new CodeExplorerAgent(), state, contextWith([]).context);
    expect(relations(result.state)).toEqual([['requested', 'JwtGuard.canActivate', GUARD]]);
  });
});

describe('Risk Classifier', () => {
  it('updates risk and priority and drops tasks that the code disproves', async () => {
    const state = await explored();
    const [database, payments] = state.investigationTasks;
    const assess = (taskId: string, decision: string) => ({ taskId, decision, riskCategory: 'CONCURRENCY', priority: 'LOW', rationale: '' });
    const { context } = contextWith([{ assessments: [assess(database!.id, 'DISMISS'), assess(payments!.id, 'DISMISS'), assess('unknown', 'DISMISS')] }]);
    const { state: after } = await step(new RiskClassifierAgent(), state, context);
    // A task that comes from a static rule cannot be dismissed.
    expect(after.investigationTasks).toMatchObject([
      { status: 'EXPLORED', riskCategory: 'DATABASE', priority: 'HIGH' },
      { status: 'DISMISSED', riskCategory: 'CONCURRENCY' },
    ]);
  });

  it('keeps tasks that the answer leaves out, and reports the risks', async () => {
    const { result, state } = await step(new RiskClassifierAgent(), await explored(), contextWith([{ assessments: [] }]).context);
    expect(state.investigationTasks.every(({ status }) => status === 'EXPLORED')).toBe(true);
    expect(result.events?.map(({ action }) => action)).toContain('risk_detected');
  });
});

describe('AI Finding Generator', () => {
  it('investigates with the collected code and never calls its own result confirmed', async () => {
    const state = await explored();
    const { context, generate } = contextWith([report([sqlInjection()]), report([doubleCharge()])]);
    const { state: after, result } = await step(new FindingGeneratorAgent(), state, context);
    expect(after.generatedFindings).toHaveLength(2);
    expect(after.generatedFindings.every(({ verificationStatus, status }) => verificationStatus === 'POTENTIAL' && status === 'CANDIDATE')).toBe(true);
    expect(after.investigationTasks.every(({ status }) => status === 'COMPLETED')).toBe(true);
    expect(result.events).toHaveLength(2);
    const { prompt } = generate.mock.calls[0][0];
    expect(prompt).toContain('caller: PaymentController.process');
    expect(prompt).toContain('    11 | ');
  });

  it('works in steps and skips the rest once the token budget is used up', async () => {
    const state = await explored();
    const template = state.investigationTasks[0]!;
    state.investigationTasks = Array.from({ length: TASKS_PER_STEP + 1 }, (_, index) => ({ ...template, id: `t${index}` }));
    const { context } = contextWith(Array.from({ length: TASKS_PER_STEP }, () => report([])));
    const { state: after } = await step(new FindingGeneratorAgent(), state, context);
    expect(after.investigationTasks.map(({ status }) => status)).toEqual(['COMPLETED', 'COMPLETED', 'COMPLETED', 'EXPLORED']);

    after.tokenUsage = { inputTokens: LIMITS.maxTokensPerReview, outputTokens: 0, requests: 9 };
    const { context: spent, generate } = contextWith([]);
    const { state: last } = await step(new FindingGeneratorAgent(), after, spent);
    expect(last.investigationTasks.at(-1)?.status).toBe('SKIPPED');
    expect(generate).not.toHaveBeenCalled();
  });
});

describe('Finding Critic', () => {
  const judge = (overrides: object = {}) => (prompt: string) => ({ reviews: idsIn(prompt, 'findingId').map((id) => verdict(id, overrides)) });
  const critique = async (state: PatchGuardState, answers: unknown[], limits = LIMITS) =>
    step(new FindingCriticAgent(), state, contextWith(answers, { limits }).context);

  it('confirms a finding only when a static rule supports it as well', async () => {
    const { state } = await critique(await generated(doubleCharge(), sqlInjection()), [judge({ confidence: 0.6 })]);
    const statuses = Object.fromEntries(state.verifiedFindings.map(({ category, verificationStatus }) => [category, verificationStatus]));
    // Both agents agree on the double charge, but nothing else supports it.
    expect(statuses).toEqual({ PAYMENT_STATE_TRANSITION: 'POTENTIAL', SQL_INJECTION: 'CONFIRMED' });
    expect(state.verifiedFindings.every(({ confidence, status }) => confidence === 0.6 && status === 'ACCEPTED')).toBe(true);
  });

  it('rejects invented code without asking Gemini', async () => {
    const state = await generated(doubleCharge({ filePath: 'src/imagined.ts' }), doubleCharge({ lineNumber: 700, endLine: 700 }));
    const { context, generate } = contextWith([]);
    const { state: after } = await step(new FindingCriticAgent(), state, context);
    expect(after.rejectedFindings.map(({ rejectionReason }) => rejectionReason)).toEqual(['UNKNOWN_FILE', 'INVALID_LINES']);
    expect(after.rejectedFindings.every(({ criticNotes }) => criticNotes)).toBe(true);
    expect(generate).not.toHaveBeenCalled();
  });

  it('rejects duplicates and keeps the stronger finding', async () => {
    const { state } = await critique(await generated(doubleCharge({ title: 'Double charging', severity: 'LOW' }), doubleCharge()), [judge()]);
    expect(state.verifiedFindings).toMatchObject([{ title: 'A payment can be charged twice' }]);
    expect(state.rejectedFindings).toMatchObject([{ rejectionReason: 'DUPLICATE', title: 'Double charging' }]);
  });

  it.each([
    [{ verdict: 'REJECTED', rejectionReason: 'UNSUPPORTED_ASSUMPTION' }, 'UNSUPPORTED_ASSUMPTION'],
    [{ verdict: 'REJECTED', rejectionReason: 'NONE' }, 'FALSE_POSITIVE'],
    [{ verdict: 'SUPPORTED', introducedByPullRequest: false }, 'NOT_INTRODUCED_BY_PR'],
  ])('stores why a finding was rejected: %j', async (overrides, reason) => {
    const { state } = await critique(await generated(doubleCharge()), [judge(overrides)]);
    expect(state.verifiedFindings).toEqual([]);
    expect(state.rejectedFindings).toMatchObject([{ status: 'REJECTED', rejectionReason: reason }]);
  });

  it('removes a wrong fix, and can lower the severity but not raise it', async () => {
    const wrong = await critique(await generated(doubleCharge()), [judge({ fixAssessment: 'WRONG', severity: 'MEDIUM' })]);
    expect(wrong.state.verifiedFindings).toMatchObject([{ suggestedFix: null, severity: 'MEDIUM' }]);
    const higher = await critique(await generated(doubleCharge()), [judge({ severity: 'CRITICAL' })]);
    expect(higher.state.verifiedFindings).toMatchObject([{ severity: 'HIGH' }]);
  });

  it('does not show the critic how confident the first agent was', async () => {
    const { context, generate } = contextWith([judge()]);
    await step(new FindingCriticAgent(), await generated(doubleCharge()), context);
    expect(generate.mock.calls[0][0].prompt).not.toContain('"confidence"');
  });

  const uncertain = judge({ verdict: 'UNCERTAIN', contextRequests: [{ symbol: 'Order.lock', filePath: DB, reason: 'May lock the row' }] });

  it('asks for more code while rounds are left, and rejects what stays undecided', async () => {
    const { state } = await critique(await generated(doubleCharge()), [uncertain]);
    expect(state).toMatchObject({ iterationCount: 2, workflowStatus: 'EXPLORING' });
    expect(state.generatedFindings).toHaveLength(1);
    expect(state.investigationTasks.at(-1)).toMatchObject({ status: 'PENDING', purpose: 'VERIFY', iteration: 2 });

    const last = await critique(await generated(doubleCharge()), [uncertain], { ...LIMITS, maxIterations: 1 });
    expect(last.state.generatedFindings).toEqual([]);
    expect(last.state.rejectedFindings).toMatchObject([{ rejectionReason: 'INSUFFICIENT_EVIDENCE', verificationStatus: 'INSUFFICIENT_EVIDENCE' }]);
  });

  it('never accepts a finding that the critic did not judge', async () => {
    const { state } = await critique(await generated(doubleCharge()), [{ reviews: [] }]);
    expect(state.verifiedFindings).toEqual([]);
    expect(state.rejectedFindings).toMatchObject([{ rejectionReason: 'INSUFFICIENT_EVIDENCE' }]);
  });
});
