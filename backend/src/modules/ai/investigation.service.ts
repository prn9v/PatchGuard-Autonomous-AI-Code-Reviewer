import { Command, isInterrupted } from '@langchain/langgraph';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../prisma/prisma.service';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { ReviewEvent } from '../../shared/constants/reviews';
import { GithubApiError } from '../github/github-api.error';
import { GithubApiService } from '../github/github-api.service';
import type { AgentContext, InvestigationAgent, PullRequestContext } from './agents/agent';
import { CheckpointService } from './checkpoint/checkpoint.service';
import { GeminiError } from './gemini/gemini.error';
import { GeminiService } from './gemini/gemini.service';
import { LlmUsageService } from './gemini/llm-usage.service';
import { TokenMeter } from './gemini/token-meter';
import { type ApprovalAnswer, InvestigationGraph } from './graph/investigation.graph';
import { toProgress } from './graph/progress';
import type { Step } from './graph/routing';
import { summarize } from './graph/summary';
import { PermanentReviewError, ReviewStoppedError } from './review.errors';
import { type ReviewLease, ReviewStore } from './review-store.service';
import type { PatchGuardState, PatchGuardUpdate } from './state/patchguard.state';
import { RepositoryReader } from './tools/repository-reader';

const STOP_CHECK_MS = 2_000;

interface LoadedReview {
  repositoryId: string;
  pullRequestId: string;
  baseCommitSha: string;
  headCommitSha: string;
  installationId: bigint;
  fullName: string;
  number: number;
  pullRequest: PullRequestContext;
}

/** Runs one review from claim to result, to the next question for a person, or from its last checkpoint on. */
@Injectable()
export class InvestigationService {
  private readonly logger = new Logger(InvestigationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubApiService,
    private readonly gemini: GeminiService,
    private readonly graph: InvestigationGraph,
    private readonly checkpoints: CheckpointService,
    private readonly store: ReviewStore,
    private readonly usage: LlmUsageService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** `shutdown` interrupts the work without ending the review. */
  async run(reviewId: string, shutdown: AbortSignal): Promise<void> {
    const claimed = await this.store.claim(reviewId);
    if (!claimed) return;
    const { lease } = claimed;

    const stop = new AbortController();
    const signal = AbortSignal.any([shutdown, stop.signal]);
    const watch = setInterval(() => {
      this.store.isHeld(lease).then(
        (held) => {
          if (!held) stop.abort(new ReviewStoppedError());
        },
        () => undefined, // The database is briefly away. The next write will notice a real problem.
      );
    }, STOP_CHECK_MS);
    try {
      await this.investigate(lease, signal);
    } catch (error) {
      // Libraries wrap or replace the reason when they are aborted.
      if (signal.aborted) throw signal.reason;
      throw error;
    } finally {
      clearInterval(watch);
    }
  }

  private async investigate(lease: ReviewLease, signal: AbortSignal): Promise<void> {
    const review = await this.load(lease);
    const limits = this.config.investigation;
    const { maxIterations, maxTasks } = limits;
    const ref = { installationId: review.installationId, fullName: review.fullName, number: review.number };
    let reader: RepositoryReader | undefined;

    const contextFor = (state: PatchGuardState, meter: TokenMeter): AgentContext => {
      reader ??= new RepositoryReader(
        this.github,
        ref,
        review.headCommitSha,
        limits,
        new Set(review.pullRequest.files.map(({ filename }) => filename)),
        state.exploredFiles.map(({ filePath }) => filePath),
      );
      return {
        pullRequest: review.pullRequest,
        ref,
        reader,
        gemini: this.gemini,
        limits,
        meter,
        signal,
        record: (work) => this.store.record(lease, work),
      };
    };

    const graph = this.graph.compile({
      run: (agent, state) => this.runAgent(lease, agent, state, contextFor, signal),
      requestApproval: async () => ({
        approvalRequestId: await this.store.requestApproval(lease, this.config.publishing.approvalTimeoutMs),
        workflowStatus: 'AWAITING_APPROVAL',
      }),
      finalize: (state) => this.finalize(lease, state),
      maxIterations,
      checkpointer: await this.checkpoints.saver(),
    });
    const options = {
      configurable: { thread_id: lease.threadId },
      signal,
      // The checkpoint is stored before the next step starts.
      durability: 'sync' as const,
      // Every round has four kinds of steps, and the generator may repeat for each task.
      recursionLimit: 20 + maxIterations * (4 + maxTasks),
    };
    const { next, tasks } = await graph.getState(options);
    const initial: PatchGuardUpdate = {
      reviewId: lease.reviewId,
      repositoryId: review.repositoryId,
      pullRequestId: review.pullRequestId,
      baseCommitSha: review.baseCommitSha,
      headCommitSha: review.headCommitSha,
    };
    // Null continues with the step that was interrupted.
    let input: PatchGuardUpdate | Command<ApprovalAnswer, PatchGuardUpdate, Step> | null = next.length > 0 ? null : initial;
    if (tasks.some(({ interrupts }) => interrupts.length > 0)) {
      const answer = await this.store.answer(lease.reviewId);
      if (!answer?.decision) {
        // Someone cancelled the review while it waited, or it stopped just before the pause was stored. It asks again.
        await this.store.requestApproval(lease, this.config.publishing.approvalTimeoutMs);
        return this.pause(lease, (await graph.getState(options)).values as PatchGuardState);
      }
      input = new Command({ resume: { approvalRequestId: answer.id, decision: answer.decision } });
    }
    const result = await graph.invoke(input, options);
    if (isInterrupted(result)) await this.pause(lease, result);
  }

  private async pause(lease: ReviewLease, state: PatchGuardState): Promise<void> {
    await this.store.pause(lease, {
      summary: summarize(state),
      totalFindings: state.verifiedFindings.length,
      progress: toProgress({ ...state, workflowStatus: 'AWAITING_APPROVAL' }),
    });
  }

  private async runAgent(
    lease: ReviewLease,
    agent: InvestigationAgent,
    state: PatchGuardState,
    contextFor: (state: PatchGuardState, meter: TokenMeter) => AgentContext,
    signal: AbortSignal,
  ): Promise<PatchGuardUpdate> {
    signal.throwIfAborted();
    if (agent.startEvent) {
      await this.store.addEvents(lease, [{ action: agent.startEvent, details: { iteration: Math.max(1, state.iterationCount) } }]);
    }
    const meter = new TokenMeter();
    const startedAt = Date.now();
    const log = (status: 'SUCCEEDED' | 'FAILED', input: string, output: string) => ({
      agentName: agent.name,
      inputSummary: input.slice(0, 1_000),
      outputSummary: output.slice(0, 1_000),
      executionTime: Date.now() - startedAt,
      inputTokens: meter.usage.inputTokens,
      outputTokens: meter.usage.outputTokens,
      model: meter.usage.requests > 0 ? this.gemini.model : null,
      status,
    });
    try {
      const { update, input, output, events = [], persist } = await agent.run(state, contextFor(state, meter));
      signal.throwIfAborted();
      await this.store.recordStep(lease, {
        log: log('SUCCEEDED', input, output),
        events: [
          ...events,
          { action: ReviewEvent.AgentCompleted, details: { agent: agent.name, iteration: Math.max(1, state.iterationCount), summary: output } },
        ],
        // Neither channel with a reducer is part of the progress.
        progress: toProgress({ ...state, ...update } as PatchGuardState),
        persist,
      });
      return {
        ...update,
        tokenUsage: meter.usage,
        investigationHistory: [
          { at: new Date().toISOString(), agent: agent.name, iteration: Math.max(1, state.iterationCount), summary: output },
        ],
      };
    } catch (error) {
      if (!signal.aborted && !(error instanceof ReviewStoppedError)) {
        await this.store
          .recordStep(lease, { log: log('FAILED', '', failureText(error)), events: [] })
          .catch((reason: unknown) => this.logger.warn(`Could not log a failed step: ${String(reason)}`));
      }
      throw error;
    } finally {
      await this.usage.record(meter.calls, { reviewRunId: lease.reviewId, agentName: agent.name });
    }
  }

  private async finalize(lease: ReviewLease, state: PatchGuardState): Promise<PatchGuardUpdate> {
    const update = { finalSummary: summarize(state), workflowStatus: 'COMPLETED' as const };
    await this.store.complete(lease, {
      summary: update.finalSummary,
      totalFindings: state.verifiedFindings.length,
      progress: toProgress({ ...state, ...update }),
    });
    return update;
  }

  private async load({ reviewId }: ReviewLease): Promise<LoadedReview> {
    const run = await this.prisma.reviewRun.findUniqueOrThrow({
      where: { id: reviewId },
      include: { pullRequest: { include: { repository: true, files: true } } },
    });
    const { pullRequest } = run;
    const { repository } = pullRequest;
    // The stored files belong to the current head. For an older commit they would be the wrong ones.
    if (pullRequest.commitSha !== run.commitSha) {
      throw new PermanentReviewError('The pull request has a newer commit.');
    }
    if (!repository.isActive || repository.installationId === null) {
      throw new PermanentReviewError('PatchGuard is not connected to this repository any more.');
    }
    return {
      repositoryId: repository.id,
      pullRequestId: pullRequest.id,
      baseCommitSha: pullRequest.baseCommitSha,
      headCommitSha: run.commitSha,
      installationId: repository.installationId,
      fullName: repository.fullName,
      number: pullRequest.prNumber,
      pullRequest: { title: pullRequest.title, description: pullRequest.description, files: pullRequest.files },
    };
  }
}

/** Only sentences that PatchGuard wrote itself are shown. Other messages can contain code or addresses. */
export function failureText(error: unknown): string {
  if (error instanceof GeminiError || error instanceof PermanentReviewError) return error.message;
  if (error instanceof GithubApiError) {
    if (error.retryable || error.status === undefined) return 'GitHub did not answer, or its request limit was reached.';
    return `GitHub refused access to the repository (${error.status}). Check that the GitHub App is still installed.`;
  }
  return 'An unexpected error occurred.';
}
