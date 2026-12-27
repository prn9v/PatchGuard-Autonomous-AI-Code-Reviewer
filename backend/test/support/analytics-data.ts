import { randomUUID } from 'node:crypto';
import type { FindingCategory, FindingSeverity, Prisma, PrismaClient, ReviewRunStatus } from '@prisma/client';

let nextId = 1_000;

export async function addRepository(prisma: PrismaClient, fullName: string, userIds: string[] = []) {
  const [owner, name] = fullName.split('/') as [string, string];
  return prisma.repository.create({
    data: { githubRepoId: nextId++, name, fullName, owner, defaultBranch: 'main', access: { create: userIds.map((userId) => ({ userId })) } },
  });
}

interface ReviewOptions {
  startedAt: Date;
  /** Milliseconds until PatchGuard was done. */
  duration?: number;
  status?: ReviewRunStatus;
  /** How long a person thought about it before it was completed. */
  decisionTime?: number;
  findings?: { category?: FindingCategory; severity?: FindingSeverity; rejectionReason?: string; verified?: boolean }[];
  calls?: { agentName?: string; inputTokens: number; outputTokens: number; estimatedCost: number | null }[];
  steps?: { agentName: string; executionTime: number; status?: 'SUCCEEDED' | 'FAILED' }[];
  sandbox?: { status: 'COMPLETED' | 'EXECUTION_FAILED' | 'SKIPPED'; duration: number };
  pullRequestId?: string;
}

/** Stores a finished review as the real workflow would have done. */
export async function addReview(prisma: PrismaClient, repositoryId: string, options: ReviewOptions) {
  const { startedAt, duration = 60_000, status = 'COMPLETED', decisionTime, findings = [], calls = [], steps = [], sandbox } = options;
  const number = nextId++;
  const pullRequestId =
    options.pullRequestId ??
    (
      await prisma.pullRequest.create({
        data: {
          repositoryId,
          githubPrId: number,
          prNumber: number,
          title: `Change ${number}`,
          sourceBranch: 'feature',
          targetBranch: 'main',
          author: 'octo-dev',
          htmlUrl: 'https://github.com/acme/api/pull/1',
          commitSha: randomUUID(),
          baseCommitSha: randomUUID(),
          githubCreatedAt: startedAt,
          githubUpdatedAt: startedAt,
        },
      })
    ).id;
  const asked = new Date(startedAt.getTime() + duration);
  const completed = status === 'COMPLETED' || status === 'FAILED';
  const run = await prisma.reviewRun.create({
    data: {
      pullRequestId,
      commitSha: randomUUID(),
      status,
      startedAt,
      createdAt: startedAt,
      completedAt: completed ? new Date(asked.getTime() + (decisionTime ?? 0)) : null,
      totalFindings: findings.filter(({ rejectionReason }) => !rejectionReason).length,
      ...(decisionTime === undefined
        ? {}
        : { approvalRequests: { create: { revision: 1, status: 'APPROVED', createdAt: asked, expiresAt: new Date(asked.getTime() + 1e9) } } }),
      llmUsage: { create: calls.map(({ agentName = 'critic', ...call }) => ({ agentName, model: 'gemini-test', executionTime: 500, createdAt: startedAt, ...call })) },
      logs: { create: steps.map(({ status: outcome = 'SUCCEEDED', ...step }) => ({ ...step, status: outcome, inputSummary: '', outputSummary: '', createdAt: startedAt })) },
    },
  });
  const verification = sandbox && (await prisma.verificationRun.create({ data: { reviewRunId: run.id, commitSha: run.commitSha, startedAt, ...sandbox } }));
  for (const { category = 'LOGIC_BUG', severity = 'MEDIUM', rejectionReason, verified } of findings) {
    const data: Prisma.FindingUncheckedCreateInput = {
      reviewRunId: run.id,
      filePath: 'src/a.ts',
      lineNumber: 1,
      endLine: 1,
      title: 'A bug',
      description: 'It breaks',
      category,
      severity,
      confidence: 0.9,
      evidence: [],
      impact: '',
      relatedSymbols: [],
      verificationStatus: 'CONFIRMED',
      status: rejectionReason ? 'REJECTED' : 'ACCEPTED',
      rejectionReason,
    };
    const finding = await prisma.finding.create({ data });
    if (verified && verification) {
      await prisma.verificationResult.create({
        data: { verificationRunId: verification.id, findingId: finding.id, kind: 'FINDING', testName: 'test', status: 'VERIFIED' },
      });
    }
  }
  return run;
}

export function addBenchmarkRun(prisma: PrismaClient, overrides: Partial<Prisma.EvaluationRunUncheckedCreateInput> = {}) {
  const completedAt = (overrides.completedAt as Date | undefined) ?? new Date();
  return prisma.evaluationRun.create({
    data: {
      benchmarkName: 'patchguard-core',
      datasetVersion: 'test',
      engine: 'GEMINI',
      model: 'gemini-test',
      totalFixtures: 32,
      completedFixtures: 32,
      status: 'COMPLETED',
      precision: 0.8,
      recall: 0.6,
      f1Score: 0.6857,
      falsePositiveRate: 0.1,
      createdAt: completedAt,
      startedAt: completedAt,
      ...overrides,
      completedAt,
    },
  });
}
