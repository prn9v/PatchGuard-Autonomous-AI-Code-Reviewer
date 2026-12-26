import type { AgentContext, AgentResult, InvestigationAgent } from '../../src/modules/ai/agents/agent';
import { TokenMeter } from '../../src/modules/ai/gemini/token-meter';
import type { PatchGuardState } from '../../src/modules/ai/state/patchguard.state';
import { RepositoryReader } from '../../src/modules/ai/tools/repository-reader';
import type { InvestigationLimits } from '../../src/config/configuration';
import { FILES, STORED_FILES } from './payment-repo';

export const LIMITS: InvestigationLimits = {
  maxIterations: 3,
  maxTasks: 10,
  maxDepth: 2,
  maxExploredFiles: 40,
  maxChangedFiles: 50,
  maxFileBytes: 200_000,
  maxContextTokens: 24_000,
  maxTokensPerReview: 600_000,
};

export const emptyState = (overrides: Partial<PatchGuardState> = {}): PatchGuardState => ({
  reviewId: 'review',
  repositoryId: 'repository',
  pullRequestId: 'pull-request',
  baseCommitSha: '0'.repeat(40),
  headCommitSha: 'a'.repeat(40),
  changedFiles: [],
  parsedHunks: [],
  detectedSymbols: [],
  riskSignals: [],
  riskCategories: [],
  investigationTasks: [],
  exploredFiles: [],
  relevantFunctions: [],
  relatedTests: [],
  generatedFindings: [],
  verifiedFindings: [],
  rejectedFindings: [],
  investigationHistory: [],
  tokenUsage: { inputTokens: 0, outputTokens: 0, requests: 0 },
  iterationCount: 0,
  roundBase: { iterations: 0, tokens: 0 },
  verifications: [],
  approvalRequestId: null,
  decision: null,
  outcome: null,
  finalSummary: '',
  workflowStatus: 'PLANNING',
  ...overrides,
});

export function githubWith(files: Record<string, string>) {
  return {
    getTree: jest.fn().mockResolvedValue({
      truncated: false,
      tree: Object.entries(files).map(([path, text]) => ({ path, type: 'blob', mode: '100644', size: Buffer.byteLength(text) })),
    }),
    getFileContent: jest.fn((_ref: unknown, path: string) => Promise.resolve(files[path] ?? '')),
    searchCode: jest.fn().mockResolvedValue([] as string[]),
  };
}

export function readerFor(files: Record<string, string>, changed: string[] = [], limits: Partial<InvestigationLimits> = {}) {
  const github = githubWith(files);
  const reader = new RepositoryReader(
    github,
    { installationId: 1n, fullName: 'acme/api' },
    'a'.repeat(40),
    { ...LIMITS, ...limits },
    new Set(changed),
  );
  return { github, reader };
}

/** An agent context whose Gemini returns the given answers in order. */
export function contextWith(answers: unknown[], overrides: Partial<AgentContext> = {}) {
  const generate = jest.fn();
  for (const answer of answers) {
    generate.mockImplementationOnce(({ meter, prompt }: { meter: TokenMeter; prompt: string }) => {
      meter.add(100, 20);
      return Promise.resolve(typeof answer === 'function' ? (answer as (prompt: string) => unknown)(prompt) : answer);
    });
  }
  const context: AgentContext = {
    pullRequest: { title: 'Simplify payment', description: 'Cleanup', files: STORED_FILES },
    ref: { installationId: 1n, fullName: 'acme/api', number: 7 },
    record: () => Promise.resolve(),
    reader: readerFor(FILES, STORED_FILES.map(({ filename }) => filename)).reader,
    gemini: { generate: generate as never },
    limits: LIMITS,
    meter: new TokenMeter(),
    signal: new AbortController().signal,
    ...overrides,
  };
  return { context, generate };
}

/** Runs an agent and merges its update, as the graph would. */
export async function step(agent: InvestigationAgent, state: PatchGuardState, context: AgentContext) {
  const result: AgentResult = await agent.run(state, context);
  return { result, state: { ...state, ...result.update } as PatchGuardState };
}
