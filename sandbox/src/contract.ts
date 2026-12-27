import { z } from 'zod';

/**
 * The interface between the PatchGuard API and this service. The API checks
 * answers against its own copy in backend/src/modules/sandbox/sandbox.contract.ts.
 */

const path = z.string().min(1).max(500);

/** There is no field for a command: callers can only name files. */
export const runRequestSchema = z.strictObject({
  id: z.uuid(),
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
  changedFiles: z.array(path).min(1).max(500),
  /** Tests to run. When none exists in a project, its whole suite runs. */
  testFiles: z.array(path).max(200).default([]),
  /** Whether to run static analysis on the changed files. */
  analysis: z.boolean().default(true),
});
export type RunRequest = z.output<typeof runRequestSchema>;

export type Ecosystem = 'node' | 'python' | 'java';
export type StepKind = 'install' | 'test' | 'analysis';
export type StepOutcome =
  | 'PASSED'
  | 'FAILED'
  /** The tool did not get far enough to give a result. */
  | 'ERROR'
  | 'TIMEOUT'
  | 'OUT_OF_MEMORY';

export interface TestCase {
  name: string;
  /** Relative to the repository, when the tool reports it. */
  file: string | null;
  status: 'PASSED' | 'FAILED' | 'SKIPPED';
  message: string | null;
}

export interface Issue {
  tool: string;
  rule: string | null;
  file: string;
  line: number;
  message: string;
}

export interface StepResult {
  kind: StepKind;
  tool: string;
  command: string[];
  outcome: StepOutcome;
  exitCode: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  tests: TestCase[];
  /** How many tests the tool reported. `tests` is shortened to the most important ones. */
  testCount: number;
  issues: Issue[];
}

export interface ProjectResult {
  ecosystem: Ecosystem;
  /** Directory in the repository. Empty for the top level. */
  root: string;
  environment: string;
  /** Things a person should know, such as why a step was left out. */
  notes: string[];
  steps: StepResult[];
}

export interface RunResult {
  commitSha: string;
  projects: ProjectResult[];
  /** Why nothing was run. */
  notes: string[];
}

export type RunState = 'WAITING_FOR_SOURCE' | 'QUEUED' | 'RUNNING' | 'FINISHED' | 'FAILED';

export interface RunView {
  id: string;
  state: RunState;
  result: RunResult | null;
  /** Set when the state is FAILED. */
  error: string | null;
}
