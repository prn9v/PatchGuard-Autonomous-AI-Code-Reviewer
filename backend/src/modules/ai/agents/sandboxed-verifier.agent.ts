import { Injectable, Logger } from '@nestjs/common';
import type { VerificationTarget } from '@prisma/client';
import { ReviewEvent } from '../../../shared/constants/reviews';
import { errorMessage } from '../../../shared/utils/errors';
import { GithubApiError } from '../../github/github-api.error';
import { GithubApiService } from '../../github/github-api.service';
import { SandboxClient, SandboxError } from '../../sandbox/sandbox.client';
import type { FindingState, FindingVerification } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import { isTestPath } from '../tools/languages';
import { judge, projectOf } from '../verification/verdicts';
import { type ExecutedCommit, saveVerification } from '../verification/verification-records';
import type { AgentContext, AgentResult, InvestigationAgent } from './agent';

const MAX_TEST_FILES = 200;
const MAX_CHANGED_FILES = 500;

/**
 * Runs the tests and static analysis of the pull request in the sandbox and
 * compares the results with each finding. A sandbox that is missing or fails
 * never stops the review: the findings then say that they were not tested.
 */
@Injectable()
export class SandboxedVerifierAgent implements InvestigationAgent {
  readonly name = 'SandboxedVerifier';
  readonly startEvent = ReviewEvent.VerificationStarted;
  private readonly logger = new Logger(SandboxedVerifierAgent.name);

  constructor(
    private readonly github: GithubApiService,
    private readonly sandbox: SandboxClient,
  ) {}

  async run(state: PatchGuardState, context: AgentContext): Promise<AgentResult> {
    const findings = state.verifiedFindings;
    const testFiles = testsToRun(state);
    if (this.sandbox.enabled) await announce(state, context);

    const head = await this.execute('HEAD', state.headCommitSha, state, testFiles, context);
    // Without a failure there is nothing that the earlier commit could explain.
    const needsBase = head.projects.some(({ steps }) => steps.some(({ tests }) => tests.some(({ status }) => status === 'FAILED')));
    const base = needsBase ? await this.execute('BASE', await this.baseOf(state, context), state, testFiles, context) : null;

    const verdicts = findings.map((finding) => ({
      ...this.verdictFor(finding, state, head, base),
      projectRoot: projectOf(finding.filePath, head.projects)?.root ?? null,
    }));
    const verifications = verdicts.map(({ projectRoot: _root, ...verdict }) => verdict);
    return {
      update: { verifications, workflowStatus: 'AWAITING_APPROVAL' },
      input: `${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}, ${testFiles.length} related test files`,
      output: summaryOf(verifications),
      events: [
        {
          action: ReviewEvent.VerificationCompleted,
          details: { summary: summaryOf(verifications), projects: head.projects.length, notes: head.notes.slice(0, 5) },
        },
      ],
      persist: (tx) => saveVerification(tx, state.reviewId, base ? [head, base] : [head], verdicts),
    };
  }

  private verdictFor(finding: FindingState, state: PatchGuardState, head: ExecutedCommit, base: ExecutedCommit | null): FindingVerification {
    const { findingId } = finding;
    if (head.projects.length === 0) {
      const explanation = head.notes[0] ?? 'Nothing was run for this commit.';
      return { findingId, status: head.status === 'SKIPPED' ? 'INCONCLUSIVE' : 'EXECUTION_FAILED', explanation, source: null };
    }
    const baseRan = base !== null && base.projects.length > 0;
    return judge({ finding, relatedTests: testsOf(finding, state), head: head.projects, base: baseRan ? base.projects : null });
  }

  private async execute(
    target: VerificationTarget,
    commitSha: string,
    state: PatchGuardState,
    testFiles: string[],
    { ref, signal }: AgentContext,
  ): Promise<ExecutedCommit> {
    const startedAt = new Date();
    const finish = (status: ExecutedCommit['status'], projects: ExecutedCommit['projects'], notes: string[]): ExecutedCommit => ({
      target,
      commitSha,
      startedAt,
      completedAt: new Date(),
      projects,
      notes,
      status,
    });
    if (!this.sandbox.enabled) {
      return finish('SKIPPED', [], ['The sandbox is not configured on this server, so no code was run.']);
    }
    const changedFiles = state.changedFiles
      .filter(({ status }) => status !== 'removed')
      .map(({ filePath }) => filePath)
      .slice(0, MAX_CHANGED_FILES);
    if (changedFiles.length === 0) return finish('SKIPPED', [], ['The pull request only removes files, so no code was run.']);
    try {
      const archive = await this.github.getArchive(ref, commitSha, this.sandbox.maxArchiveBytes, signal);
      const request = { commitSha, changedFiles, testFiles, analysis: target === 'HEAD' };
      const { projects, notes } = await this.sandbox.run(request, archive, signal);
      return finish('SKIPPED', projects, notes);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof SandboxError || error instanceof GithubApiError)) throw error;
      this.logger.warn(`Verification of ${commitSha} failed: ${errorMessage(error)}`);
      return finish('EXECUTION_FAILED', [], [reasonFor(error)]);
    }
  }

  /** What the pull request really changes starts at the merge base, not at the tip of the target branch. */
  private async baseOf(state: PatchGuardState, { ref, signal }: AgentContext): Promise<string> {
    try {
      return await this.github.getMergeBase(ref, state.baseCommitSha, state.headCommitSha);
    } catch (error) {
      signal.throwIfAborted();
      this.logger.warn(`Could not find the merge base: ${errorMessage(error)}`);
      return state.baseCommitSha;
    }
  }
}

function reasonFor(error: SandboxError | GithubApiError): string {
  if (error instanceof SandboxError) return error.message;
  if (error.status === 413) return 'The repository is too large for the sandbox.';
  return 'The source code could not be downloaded from GitHub.';
}

/** Shows on the dashboard that the sandbox is working. The results replace this entry. */
const announce = (state: PatchGuardState, { record }: AgentContext): Promise<void> =>
  record(async (tx) => {
    await tx.verificationRun.deleteMany({ where: { reviewRunId: state.reviewId } });
    await tx.verificationRun.create({ data: { reviewRunId: state.reviewId, commitSha: state.headCommitSha } });
  });

/** Tests that the explorer connected with the finding's code. */
function testsOf(finding: FindingState, state: PatchGuardState): string[] {
  const origin = state.investigationTasks.find(({ id }) => id === finding.taskId)?.originId;
  return state.relevantFunctions
    .filter(({ relation, originIds }) => relation === 'test' && origin !== undefined && originIds.includes(origin))
    .map(({ filePath }) => filePath);
}

function testsToRun(state: PatchGuardState): string[] {
  const changed = state.changedFiles.filter(({ filePath, status }) => status !== 'removed' && isTestPath(filePath));
  const paths = [...state.verifiedFindings.flatMap((finding) => testsOf(finding, state)), ...changed.map(({ filePath }) => filePath)];
  return [...new Set(paths)].slice(0, MAX_TEST_FILES);
}

const LABELS: [FindingVerification['status'], string][] = [
  ['VERIFIED', 'verified'],
  ['PARTIALLY_VERIFIED', 'partially verified'],
  ['NOT_REPRODUCED', 'not reproduced'],
  ['INCONCLUSIVE', 'inconclusive'],
  ['EXECUTION_FAILED', 'could not be tested'],
];

export function summaryOf(verifications: Pick<FindingVerification, 'status'>[]): string {
  return LABELS.map(([status, label]) => ({ label, count: verifications.filter((item) => item.status === status).length }))
    .filter(({ count }) => count > 0)
    .map(({ label, count }) => `${count} ${label}`)
    .join(', ');
}
