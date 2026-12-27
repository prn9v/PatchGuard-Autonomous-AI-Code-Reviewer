import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { DelayedError, Job, Queue, UnrecoverableError } from 'bullmq';
import { GraphRecursionError } from '@langchain/langgraph';
import { runJobInContext } from '../../common/logging/request-context';
import { RECOVER_REVIEWS_JOB, REVIEW_QUEUE } from '../../shared/constants/reviews';
import { errorMessage } from '../../shared/utils/errors';
import { GithubApiError } from '../github/github-api.error';
import type { ReviewJobData } from '../reviews/review-queue.service';
import { GeminiError } from './gemini/gemini.error';
import { failureText, InvestigationService } from './investigation.service';
import { PermanentReviewError, ReviewStoppedError, WorkerShutdownError } from './review.errors';
import { ReviewRecoveryService } from './review-recovery.service';
import { ReviewStore } from './review-store.service';

const RECOVERY_INTERVAL_MS = 60_000;
const CONCURRENT_REVIEWS = 2;
const RESUME_DELAY_MS = 1_000;
const MAX_RATE_LIMIT_WAITS = 5;
const MAX_RATE_LIMIT_WAIT_MS = 3_600_000;

/** Runs investigations in the background, outside of HTTP requests. */
@Processor(REVIEW_QUEUE, { concurrency: CONCURRENT_REVIEWS })
export class ReviewProcessor extends WorkerHost implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReviewProcessor.name);
  private readonly shutdown = new AbortController();

  constructor(
    @InjectQueue(REVIEW_QUEUE) private readonly queue: Queue,
    private readonly investigations: InvestigationService,
    private readonly recovery: ReviewRecoveryService,
    private readonly store: ReviewStore,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: the API must be able to start while Redis is down.
    this.queue
      .upsertJobScheduler(
        RECOVER_REVIEWS_JOB,
        { every: RECOVERY_INTERVAL_MS },
        { name: RECOVER_REVIEWS_JOB, opts: { removeOnComplete: true, removeOnFail: 10 } },
      )
      .catch((error: unknown) => this.logger.error(`Could not schedule review recovery: ${errorMessage(error)}`));
  }

  /** Runs before the worker and the database connections close. */
  async onModuleDestroy(): Promise<void> {
    this.shutdown.abort(new WorkerShutdownError());
    await this.worker.close();
  }

  async process(job: Job<ReviewJobData>, token?: string): Promise<void> {
    await runJobInContext(job, () => this.handle(job, token));
  }

  private async handle(job: Job<ReviewJobData>, token?: string): Promise<void> {
    if (job.name === RECOVER_REVIEWS_JOB) {
      await this.recovery.recover();
      return;
    }
    const { reviewId } = job.data;
    try {
      // A decision can arrive while this job is still ending. Its own job would then be refused as a duplicate.
      do await this.investigations.run(reviewId, this.shutdown.signal);
      while (await this.store.isPending(reviewId));
    } catch (error) {
      if (error instanceof ReviewStoppedError) return;
      if (error instanceof WorkerShutdownError) {
        // Goes back to the queue without using up one of its attempts.
        await job.moveToDelayed(Date.now() + RESUME_DELAY_MS, token);
        throw new DelayedError();
      }
      await this.waitForGithub(job, token, error);
      await this.handleFailure(job, error);
    }
  }

  /** GitHub says when its request limit ends. Trying earlier would only use up the attempts. */
  private async waitForGithub(job: Job<ReviewJobData>, token: string | undefined, error: unknown): Promise<void> {
    const waits = job.data.rateLimitWaits ?? 0;
    if (!(error instanceof GithubApiError) || error.retryAfterMs === undefined || waits >= MAX_RATE_LIMIT_WAITS) return;
    const delay = Math.min(error.retryAfterMs + RESUME_DELAY_MS, MAX_RATE_LIMIT_WAIT_MS);
    this.logger.warn(`Review ${job.data.reviewId} waits ${Math.round(delay / 1_000)} s for GitHub's request limit`);
    await job.updateData({ ...job.data, rateLimitWaits: waits + 1 });
    await job.moveToDelayed(Date.now() + delay, token);
    throw new DelayedError();
  }

  private async handleFailure(job: Job<ReviewJobData>, error: unknown): Promise<never> {
    const { reviewId } = job.data;
    const permanent = isPermanent(error);
    const lastTry = permanent || job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    this.logger.warn(`Review ${reviewId} ${lastTry ? 'failed' : 'will be retried'}: ${errorMessage(error)}`);
    if (lastTry) await this.store.fail(reviewId, failureText(error));
    throw permanent ? new UnrecoverableError(errorMessage(error)) : error;
  }

  /** Also covers jobs that BullMQ gives up on because their worker kept disappearing. */
  @OnWorkerEvent('failed')
  onFailed(job: Job<ReviewJobData> | undefined, error: Error): void {
    if (!job || job.name === RECOVER_REVIEWS_JOB || !/stalled/i.test(error.message)) return;
    this.store
      .fail(job.data.reviewId, 'The review was interrupted repeatedly.')
      .catch((reason: unknown) => this.logger.error(`Could not mark a review as failed: ${errorMessage(reason)}`));
  }
}

function isPermanent(error: unknown): boolean {
  return (
    error instanceof PermanentReviewError ||
    error instanceof GraphRecursionError ||
    ((error instanceof GeminiError || error instanceof GithubApiError) && !error.retryable)
  );
}
