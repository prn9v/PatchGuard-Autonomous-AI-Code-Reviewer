import type { Ecosystem, StepKind } from '../contract';
import type { SourceEntry } from '../source-archive';

/** The only writable volume in a container. It lives in memory and disappears with the run. */
export const WORK = '/work';
export const SRC = `${WORK}/src`;
export const DEPS = `${WORK}/deps`;
export const REPORTS = `${WORK}/reports`;

export type ReportFormat = 'jest' | 'junit' | 'eslint' | 'ruff' | 'mypy' | 'checkstyle' | 'spotbugs';

export interface PlannedStep {
  kind: StepKind;
  tool: string;
  /** Program and arguments. They are never joined into a shell command. */
  command: string[];
  /** Relative to the repository. */
  cwd: string;
  env?: Record<string, string>;
  /** A file or directory in the container, or `stdout`. */
  report?: { format: ReportFormat; path: string };
}

/** Everything that will happen for one project. Commands come only from the profiles in this directory. */
export interface ProjectPlan {
  ecosystem: Ecosystem;
  root: string;
  environment: string;
  notes: string[];
  /** Files that dependency installation gets to see. Source code is not among them. */
  manifests: string[];
  /** Files written by this service, relative to `WORK`. */
  generated: [string, SourceEntry][];
  steps: PlannedStep[];
}

export interface PlanContext {
  /** Whether dependencies may be installed from the public registries. */
  mayInstall: boolean;
  proxyUrl: string | null;
  changedFiles: string[];
  testFiles: string[];
  analysis: boolean;
}

export const POLICY_NOTE =
  'The project has dependencies, and installing them is turned off on this server. Set SANDBOX_DEPENDENCY_POLICY=registry to allow it.';
