import { posix } from 'node:path';
import type { SandboxIssue, SandboxProject, SandboxStep, SandboxTest } from '../../sandbox/sandbox.contract';
import type { FindingState, FindingVerification } from '../state/investigation.types';
import { linesNamedIn, pointsAt } from './output-locations';

/** How far a failure may be from the finding's lines and still count as the same place. */
const NEAR_LINES = 5;
const NEAR_ISSUE_LINES = 2;

/** ESLint rules that report behaviour, not style. */
const ESLINT_DEFECTS = new Set([
  'no-undef',
  'no-unreachable',
  'no-dupe-keys',
  'no-dupe-args',
  'no-dupe-else-if',
  'no-duplicate-case',
  'no-self-compare',
  'no-unsafe-finally',
  'no-unsafe-negation',
  'no-unsafe-optional-chaining',
  'no-cond-assign',
  'no-constant-condition',
  'no-const-assign',
  'no-eval',
  'no-implied-eval',
  'no-invalid-regexp',
  'no-loss-of-precision',
  'no-promise-executor-return',
  'no-async-promise-executor',
  'require-atomic-updates',
  'use-isnan',
  'valid-typeof',
  '@typescript-eslint/no-floating-promises',
  '@typescript-eslint/no-misused-promises',
  '@typescript-eslint/await-thenable',
  '@typescript-eslint/no-implied-eval',
  '@typescript-eslint/restrict-plus-operands',
]);
/** Ruff groups: pyflakes errors, bugbear, security, async, syntax. */
const RUFF_DEFECTS = /^(F[4-8]|B\d|S\d|ASYNC|E9|PLE)/;

export interface VerificationInput {
  finding: FindingState;
  /** Tests that belong to the code of the finding. */
  relatedTests: string[];
  /** Results of the reviewed commit. */
  head: SandboxProject[];
  /** Results of the commit before the change. Null when it was not needed or could not run. */
  base: SandboxProject[] | null;
}

type Verdict = Omit<FindingVerification, 'findingId'>;

/**
 * Decides what the results of tests and static analysis say about a finding.
 * Only a test that passed before the change, fails after it, and fails at the
 * finding's own lines proves a finding. Tests that pass never disprove one.
 */
export function judge(input: VerificationInput): FindingVerification {
  return { findingId: input.finding.findingId, ...verdictOf(input) };
}

function verdictOf({ finding, relatedTests, head, base }: VerificationInput): Verdict {
  const project = projectOf(finding.filePath, head);
  if (!project) return inconclusive('No project of a supported type contains this file, so nothing was run for it.');

  const testSteps = project.steps.filter(({ kind }) => kind === 'test');
  const tests = testSteps.flatMap((step) => step.tests);
  const failed = tests.filter(({ status }) => status === 'FAILED');
  const before = base && testsByName(projectOf(finding.filePath, base));
  const lines = { startLine: finding.lineNumber, endLine: finding.endLine };
  const isRelated = (test: SandboxTest) => relatedTests.some((path) => belongsTo(test, path));
  const hits = failed.filter(({ message }) => pointsAt(message ?? '', finding.filePath, lines, NEAR_LINES));
  const statusBefore = (test: SandboxTest) => before?.get(keyOf(test));
  const regressed = failed.filter((test) => statusBefore(test) === 'PASSED');

  const proof = regressed.find((test) => hits.includes(test));
  if (proof) {
    return {
      status: 'VERIFIED',
      explanation: `The test “${proof.name}” passes without this pull request and fails with it. The failure points at the lines of this finding.`,
      source: proof.name,
    };
  }
  const related = regressed.find((test) => isRelated(test) || linesNamedIn(test.message ?? '', finding.filePath).length > 0);
  if (related) {
    return {
      status: 'PARTIALLY_VERIFIED',
      explanation: `The test “${related.name}” covers this code. It passes without this pull request and fails with it, but the failure does not point at the lines of this finding.`,
      source: related.name,
    };
  }
  const unexplained = hits.find((test) => statusBefore(test) !== 'FAILED');
  if (unexplained) {
    return {
      status: 'PARTIALLY_VERIFIED',
      explanation: `The test “${unexplained.name}” fails at the lines of this finding. There is no result of the same test from before the pull request to compare with.`,
      source: unexplained.name,
    };
  }
  const issue = project.steps.flatMap(({ issues }) => issues).find((candidate) => supports(candidate, finding));
  if (issue) {
    const rule = [issue.tool, issue.rule].filter(Boolean).join(' ');
    return {
      status: 'PARTIALLY_VERIFIED',
      explanation: `${rule} reports a problem at line ${issue.line}: ${issue.message} No test shows the failure itself.`,
      source: rule,
    };
  }

  const broken = project.steps.find(isBroken);
  if (tests.length === 0 && broken) {
    return { status: 'EXECUTION_FAILED', explanation: `${describeBroken(broken)} No test gave a result.`, source: broken.tool };
  }
  const relatedResults = tests.filter((test) => isRelated(test) && test.status !== 'SKIPPED');
  if (relatedResults.length > 0 && relatedResults.every(({ status }) => status === 'PASSED')) {
    const amount = relatedResults.length === 1 ? 'The one test' : `All ${relatedResults.length} tests`;
    return {
      status: 'NOT_REPRODUCED',
      explanation: `${amount} for this code passed. That does not prove the code correct: the tests may not cover the case that this finding describes.`,
      source: null,
    };
  }
  if (hits.length > 0 || relatedResults.some((test) => statusBefore(test) === 'FAILED')) {
    return inconclusive('Tests for this code fail, but they failed before this pull request as well.');
  }
  if (relatedResults.length > 0) {
    return inconclusive('A test for this code fails, but nothing shows that this pull request or this finding is the cause.');
  }
  if (broken) return inconclusive(`${describeBroken(broken)} No test for this code gave a result.`);
  if (testSteps.length === 0) return inconclusive('This project has no tests that PatchGuard can run.');
  return inconclusive(
    failed.length > 0
      ? 'Some tests fail, but none of them is connected to this finding.'
      : 'No test covers the code of this finding.',
  );
}

const inconclusive = (explanation: string): Verdict => ({ status: 'INCONCLUSIVE', explanation, source: null });

/** The innermost project that contains a file. */
export function projectOf(filePath: string, projects: SandboxProject[]): SandboxProject | undefined {
  return projects
    .filter(({ root }) => root === '' || filePath.startsWith(`${root}/`))
    .sort((a, b) => b.root.length - a.root.length)[0];
}

const keyOf = ({ file, name }: SandboxTest): string => `${file ?? ''}\n${name}`;

function testsByName(project: SandboxProject | undefined): Map<string, SandboxTest['status']> {
  return new Map((project?.steps ?? []).flatMap(({ tests }) => tests.map((test) => [keyOf(test), test.status] as const)));
}

function belongsTo({ file, name }: SandboxTest, path: string): boolean {
  if (file !== null) return file === path;
  // Some tools report only the class.
  const stem = posix.basename(path).replace(/\.[^.]+$/, '');
  return name.split(/[^\w$]+/).includes(stem);
}

function supports({ tool, rule, file, line }: SandboxIssue, finding: FindingState): boolean {
  if (file !== finding.filePath || line < finding.lineNumber - NEAR_ISSUE_LINES || line > finding.endLine + NEAR_ISSUE_LINES) return false;
  const name = tool.toLowerCase();
  if (name.includes('eslint')) return ESLINT_DEFECTS.has(rule ?? '');
  if (name.includes('ruff')) return RUFF_DEFECTS.test(rule ?? '');
  // Checkstyle is about style only.
  return name.includes('mypy') || name.includes('spotbugs');
}

export const isBroken = ({ outcome, kind }: SandboxStep): boolean =>
  kind !== 'analysis' && (outcome === 'ERROR' || outcome === 'TIMEOUT' || outcome === 'OUT_OF_MEMORY' || (kind === 'install' && outcome === 'FAILED'));

function describeBroken({ tool, outcome, kind }: SandboxStep): string {
  if (outcome === 'TIMEOUT') return `${tool} was stopped because it took too long.`;
  if (outcome === 'OUT_OF_MEMORY') return `${tool} was stopped because it needed too much memory.`;
  return kind === 'install' ? `The dependencies could not be installed with ${tool}.` : `${tool} could not run.`;
}
