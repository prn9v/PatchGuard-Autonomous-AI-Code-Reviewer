import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { traceData } from '../../common/logging/request-context';
import { EVALUATE_JOB, EVALUATION_QUEUE } from '../../shared/constants/evaluations';
import { withTimeout } from '../../shared/utils/with-timeout';

const ENQUEUE_TIMEOUT_MS = 3_000;

export interface EvaluationJobData {
  evaluationId: string;
  rateLimitWaits?: number;
  requestId?: string;
}

@Injectable()
export class EvaluationQueueService {
  constructor(@InjectQueue(EVALUATION_QUEUE) private readonly queue: Queue<EvaluationJobData>) {}

  /** Queues an evaluation once: its id is the job id. */
  async enqueue(evaluationId: string): Promise<void> {
    await withTimeout(this.add(evaluationId), ENQUEUE_TIMEOUT_MS, 'Adding the evaluation job');
  }

  private async add(evaluationId: string): Promise<void> {
    const previous = await this.queue.getJob(evaluationId);
    if (previous && ((await previous.isFailed()) || (await previous.isCompleted()))) await previous.remove();
    await this.queue.add(
      EVALUATE_JOB,
      { evaluationId, ...traceData() },
      {
        jobId: evaluationId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: true,
        removeOnFail: { age: 24 * 3600 },
      },
    );
  }
}
