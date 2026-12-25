import { MemorySaver } from '@langchain/langgraph';
import { emptyState, LIMITS } from '../../../../test/support/agent-harness';
import type { InvestigationAgent } from '../agents/agent';
import { CodeExplorerAgent } from '../agents/code-explorer.agent';
import { DiffPlannerAgent } from '../agents/diff-planner.agent';
import { FindingCriticAgent } from '../agents/finding-critic.agent';
import { FindingGeneratorAgent } from '../agents/finding-generator.agent';
import { RiskClassifierAgent } from '../agents/risk-classifier.agent';
import type { FindingState, InvestigationTaskState } from '../state/investigation.types';
import type { PatchGuardState, PatchGuardUpdate } from '../state/patchguard.state';
import { InvestigationGraph } from './investigation.graph';
import { afterClassifier, afterCritic, afterGenerator, afterPlanner } from './routing';
import { summarize } from './summary';

const task = (overrides: Partial<InvestigationTaskState> = {}): InvestigationTaskState => ({
  id: 't1',
  originId: 't1',
  filePath: 'a.ts',
  symbol: null,
  riskCategory: 'PAYMENTS',
  hypothesis: 'x',
  priority: 'HIGH',
  reason: '',
  status: 'PENDING',
  iteration: 1,
  purpose: 'INVESTIGATE',
  requests: [],
  ...overrides,
});

describe('routing', () => {
  const withTasks = (...investigationTasks: InvestigationTaskState[]) => emptyState({ investigationTasks, iterationCount: 1 });

  it('ends after planning when there is nothing to investigate', () => {
    expect(afterPlanner(withTasks())).toBe('finalize');
    expect(afterPlanner(withTasks(task()))).toBe('code_symbol_explorer');
  });

  it('skips the generator when only a finding has to be verified', () => {
    expect(afterClassifier(withTasks(task({ status: 'EXPLORED' })))).toBe('finding_generator');
    expect(afterClassifier(withTasks(task({ status: 'DISMISSED' })))).toBe('finalize');
    const verifying = withTasks(task({ status: 'EXPLORED', purpose: 'VERIFY' }));
    verifying.generatedFindings = [{} as FindingState];
    expect(afterClassifier(verifying)).toBe('finding_critic');
  });

  it('repeats the generator until all tasks are done', () => {
    expect(afterGenerator(withTasks(task({ status: 'EXPLORED' })))).toBe('finding_generator');
    expect(afterGenerator(withTasks(task({ status: 'COMPLETED' })))).toBe('finding_critic');
  });

  it('explores again for new tasks, but not beyond the limit', () => {
    const state = withTasks(task());
    expect(afterCritic(3)(state)).toBe('code_symbol_explorer');
    expect(afterCritic(3)({ ...state, iterationCount: 4 })).toBe('finalize');
    expect(afterCritic(3)(withTasks(task({ status: 'COMPLETED' })))).toBe('finalize');
  });
});

describe('InvestigationGraph', () => {
  const agents = [
    new DiffPlannerAgent(),
    new CodeExplorerAgent(),
    new RiskClassifierAgent(),
    new FindingGeneratorAgent(),
    new FindingCriticAgent(),
  ] as const;
  const graph = new InvestigationGraph(...agents);
  const [planner, explorer, classifier, generator, critic] = agents.map(({ name }) => name);

  /** Replaces what each agent does, but keeps the real graph and routing. */
  const compile = (steps: Record<string, (state: PatchGuardState) => PatchGuardUpdate>, saver?: MemorySaver) => {
    const visited: string[] = [];
    const compiled = graph.compile(
      (agent: InvestigationAgent, state) => {
        visited.push(agent.name);
        return Promise.resolve({
          investigationHistory: [{ at: '', agent: agent.name, iteration: state.iterationCount, summary: '' }],
          tokenUsage: { inputTokens: 10, outputTokens: 1, requests: 1 },
          ...steps[agent.name]!(state),
        });
      },
      (state) => {
        visited.push('finalize');
        return Promise.resolve({ finalSummary: summarize(state), workflowStatus: 'COMPLETED' });
      },
      LIMITS.maxIterations,
      saver,
    );
    return { compiled, visited };
  };
  const setStatus = (status: InvestigationTaskState['status']) => (state: PatchGuardState) => ({
    investigationTasks: state.investigationTasks.map((item) => (item.status === 'DISMISSED' ? item : { ...item, status })),
  });
  const steps = {
    [planner!]: () => ({ investigationTasks: [task()], iterationCount: 1 }),
    [explorer!]: setStatus('EXPLORED'),
    [classifier!]: () => ({}),
    [generator!]: setStatus('COMPLETED'),
    [critic!]: () => ({}),
  };
  const options = { configurable: { thread_id: 't' } };

  it('runs the agents in order and adds up tokens and history', async () => {
    const { compiled, visited } = compile(steps);
    const result = await compiled.invoke({ reviewId: 'r' });
    expect(visited).toEqual([planner, explorer, classifier, generator, critic, 'finalize']);
    expect(result.tokenUsage).toEqual({ inputTokens: 50, outputTokens: 5, requests: 5 });
    expect(result.investigationHistory).toHaveLength(5);
    expect(result.workflowStatus).toBe('COMPLETED');
  });

  it('stops after the maximum number of rounds, even if the critic always wants more', async () => {
    const { compiled, visited } = compile({
      ...steps,
      [critic!]: (state) => ({ investigationTasks: [task()], iterationCount: state.iterationCount + 1 }),
    });
    await compiled.invoke({ reviewId: 'r' }, { recursionLimit: 60 });
    expect(visited.filter((name) => name === critic)).toHaveLength(LIMITS.maxIterations);
    expect(visited.at(-1)).toBe('finalize');
  });

  it('continues with the step that failed, not from the beginning', async () => {
    let broken = true;
    const { compiled, visited } = compile(
      {
        ...steps,
        [generator!]: (state) => {
          if (broken) throw new Error('crash');
          return setStatus('COMPLETED')(state);
        },
      },
      new MemorySaver(),
    );
    await expect(compiled.invoke({ reviewId: 'r' }, options)).rejects.toThrow('crash');
    expect((await compiled.getState(options)).next).toEqual(['finding_generator']);
    broken = false;
    await compiled.invoke(null, options);
    expect(visited).toEqual([planner, explorer, classifier, generator, generator, critic, 'finalize']);
  });
});

describe('summary', () => {
  const changedFiles = [{ skipReason: null }] as PatchGuardState['changedFiles'];
  it('counts findings by severity', () => {
    const verifiedFindings = [{ severity: 'HIGH' }, { severity: 'CRITICAL' }, { severity: 'HIGH' }] as FindingState[];
    expect(summarize(emptyState({ changedFiles, verifiedFindings, investigationTasks: [task()] }))).toBe(
      '3 findings: 1 critical, 2 high. 1 changed file and 1 possible problem checked.',
    );
  });
  it('says when nothing was found, nothing was reviewable, or work was skipped', () => {
    expect(summarize(emptyState())).toContain('no code');
    const text = summarize(emptyState({ changedFiles, investigationTasks: [task({ status: 'SKIPPED' })] }));
    expect(text).toContain('No defects found');
    expect(text).toContain('1 task was skipped');
  });
});
