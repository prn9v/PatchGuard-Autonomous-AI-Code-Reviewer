import { randomUUID } from 'node:crypto';
import type { Prisma, VerificationResultStatus, VerificationRunStatus, VerificationTarget } from '@prisma/client';
import type { SandboxProject, SandboxStep } from '../../sandbox/sandbox.contract';
import type { FindingVerification } from '../state/investigation.types';
import { redactSecrets } from '../tools/redaction';
import { isBroken } from './verdicts';

const MAX_LOG = 20_000;
const MAX_MESSAGE = 4_000;

/** One command as it is stored in VerificationRun.steps. */
export interface StoredStep {
  kind: SandboxStep['kind'];
  tool: string;
  command: string;
  outcome: SandboxStep['outcome'];
  exitCode: number | null;
  durationMs: number;
  testCount: number;
  stdout: string;
  stderr: string;
}

export interface ExecutedCommit {
  target: VerificationTarget;
  commitSha: string;
  startedAt: Date;
  completedAt: Date;
  projects: SandboxProject[];
  notes: string[];
  /** For a commit without projects: why. */
  status: Extract<VerificationRunStatus, 'SKIPPED' | 'EXECUTION_FAILED'>;
}

/** The end of a log says more than its start. PostgreSQL cannot store NUL characters. */
export function cleanLog(text: string, limit = MAX_LOG): string {
  const clean = redactSecrets(text.replaceAll('\0', ''));
  // Half of an emoji at the cut would not be valid text either.
  return Buffer.from(clean.length > limit ? `[… shortened]\n${clean.slice(-limit)}` : clean).toString();
}

/** Replaces everything that an earlier verification of this review stored. */
export async function saveVerification(
  tx: Prisma.TransactionClient,
  reviewRunId: string,
  commits: ExecutedCommit[],
  /** `projectRoot` is null for a file outside of all projects. Its verdict is stored with the first one. */
  verdicts: (FindingVerification & { projectRoot: string | null })[],
): Promise<void> {
  await tx.verificationRun.deleteMany({ where: { reviewRunId } });
  for (const { target, commitSha, startedAt, completedAt, projects, notes, status } of commits) {
    const common = { reviewRunId, target, commitSha, startedAt, completedAt };
    const rows: (SandboxProject | null)[] = projects.length > 0 ? projects : [null];
    for (const [index, project] of rows.entries()) {
      const mine = target === 'HEAD' ? verdicts.filter(({ projectRoot }) => (project && projectRoot !== null ? projectRoot === project.root : index === 0)) : [];
      const id = randomUUID();
      await tx.verificationRun.create({
        data: {
          id,
          ...common,
          status: project ? statusOf(project) : status,
          executionEnvironment: project?.environment ?? null,
          projectRoot: project?.root ?? '',
          duration: project ? Math.round(project.steps.reduce((sum, { durationMs }) => sum + durationMs, 0)) : 0,
          exitCode: project?.steps.findLast(({ kind }) => kind === 'test')?.exitCode ?? null,
          notes: [...(index === 0 ? notes : []), ...(project?.notes ?? [])].map((note) => cleanLog(note, MAX_MESSAGE)),
          steps: (project?.steps ?? []).map(toStoredStep) as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.verificationResult.createMany({
        data: [...mine.map(toFindingResult), ...(project ? resultsOf(project) : [])].map((result) => ({ verificationRunId: id, ...result })),
      });
    }
  }
}

function statusOf({ steps }: SandboxProject): VerificationRunStatus {
  if (steps.length === 0) return 'SKIPPED';
  return steps.some(isBroken) ? 'EXECUTION_FAILED' : 'COMPLETED';
}

const toStoredStep = ({ kind, tool, command, outcome, exitCode, durationMs, testCount, stdout, stderr }: SandboxStep): StoredStep => ({
  kind,
  tool,
  command: cleanLog(command.join(' '), 1_000),
  outcome,
  exitCode,
  durationMs: Math.round(durationMs),
  testCount,
  stdout: cleanLog(stdout),
  stderr: cleanLog(stderr),
});

type ResultRow = Omit<Prisma.VerificationResultCreateManyInput, 'verificationRunId'>;

const toFindingResult = ({ findingId, status, explanation, source }: FindingVerification): ResultRow => ({
  findingId,
  kind: 'FINDING',
  testName: cleanLog(source ?? '', 500),
  status,
  output: cleanLog(explanation, MAX_MESSAGE),
});

function resultsOf({ steps }: SandboxProject): ResultRow[] {
  const tests = steps.flatMap(({ tests: cases }) => cases).map(({ name, file, status, message }): ResultRow => ({
    kind: 'TEST',
    testName: cleanLog(file ? `${file}: ${name}` : name, 1_000),
    status: status satisfies VerificationResultStatus,
    errorOutput: message && cleanLog(message, MAX_MESSAGE),
  }));
  const issues = steps.flatMap(({ issues: found }) => found).map(({ tool, rule, file, line, message }): ResultRow => ({
    kind: 'ANALYSIS',
    testName: cleanLog([tool, rule].filter(Boolean).join(' '), 500),
    status: 'FAILED',
    errorOutput: cleanLog(`${file}:${line}: ${message}`, MAX_MESSAGE),
  }));
  return [...tests, ...issues];
}
