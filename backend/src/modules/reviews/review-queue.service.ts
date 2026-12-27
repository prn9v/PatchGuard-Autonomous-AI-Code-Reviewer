import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { traceData } from '../../common/logging/request-context';
import type { AppConfig } from '../../config/configuration';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import {
  INVESTIGATE_JOB,
  REVIEW_JOB_ATTEMPTS,
  REVIEW_JOB_BACKOFF_MS,
  REVIEW_QUEUE,
} from '../../shared/constants/reviews';
import { errorMessage } from '../../shared/utils/errors';
import { withTimeout } from '../../shared/utils/with-timeout';

const ENQUEUE_TIMEOUT_MS = 3_000;

export interface ReviewJobData {
  reviewId: string;
  /** How often the job already waited for GitHub's request limit. */
  rateLimitWaits?: number;
  requestId?: string;
}

@Injectable()
export class ReviewQueueService {
  private readonly logger = new Logger(ReviewQueueService.name);

  constructor(
    @InjectQueue(REVIEW_QUEUE) private readonly queue: Queue<ReviewJobData>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Without Gemini credentials nothing can investigate, so runs stay PENDING. */
  get enabled(): boolean {
    return Boolean(this.config.gemini.apiKey);
  }

  /** Queues a review once: the review id is the job id. Fails fast when Redis is unreachable. */
  async enqueue(reviewId: string): Promise<void> {
    await withTimeout(this.add(reviewId), ENQUEUE_TIMEOUT_MS, 'Adding the review job');
  }

  /** For callers whose own work must not fail because of the queue. Recovery picks up what is lost. */
  async tryEnqueue(reviewId: string): Promise<void> {
    if (!this.enabled) return;
    try {
      await this.enqueue(reviewId);
    } catch (error) {
      this.logger.warn(`Review ${reviewId} will be queued later: ${errorMessage(error)}`);
    }
  }

  private async add(reviewId: string): Promise<void> {
    const previous = await this.queue.getJob(reviewId);
    if (previous && ((await previous.isFailed()) || (await previous.isCompleted()))) {
      await previous.remove();
    }
    await this.queue.add(
      INVESTIGATE_JOB,
      { reviewId, ...traceData() },
      {
        jobId: reviewId,
        attempts: REVIEW_JOB_ATTEMPTS,
        backoff: { type: 'exponential', delay: REVIEW_JOB_BACKOFF_MS },
        removeOnComplete: { age: 24 * 3600, count: 1_000 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    );
  }
}
