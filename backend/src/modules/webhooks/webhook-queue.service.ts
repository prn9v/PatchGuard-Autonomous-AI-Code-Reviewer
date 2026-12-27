import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { traceData } from '../../common/logging/request-context';
import {
  PROCESS_WEBHOOK_JOB,
  WEBHOOK_JOB_ATTEMPTS,
  WEBHOOK_JOB_BACKOFF_MS,
  WEBHOOK_QUEUE,
} from '../../shared/constants/webhooks';
import { withTimeout } from '../../shared/utils/with-timeout';

const ENQUEUE_TIMEOUT_MS = 3_000;

export interface WebhookJobData {
  eventId: string;
  requestId?: string;
}

@Injectable()
export class WebhookQueueService {
  constructor(@InjectQueue(WEBHOOK_QUEUE) private readonly queue: Queue<WebhookJobData>) {}

  /**
   * Uses the event id as job id, so an event that is already waiting or running
   * is not queued twice. Fails fast when Redis is unreachable.
   */
  async enqueue(eventId: string): Promise<void> {
    await withTimeout(this.add(eventId), ENQUEUE_TIMEOUT_MS, 'Adding the webhook job');
  }

  private async add(eventId: string): Promise<void> {
    const previous = await this.queue.getJob(eventId);
    if (previous && ((await previous.isFailed()) || (await previous.isCompleted()))) {
      // A finished job would otherwise block its id until BullMQ cleans it up.
      await previous.remove();
    }
    await this.queue.add(
      PROCESS_WEBHOOK_JOB,
      { eventId, ...traceData() },
      {
        jobId: eventId,
        attempts: WEBHOOK_JOB_ATTEMPTS,
        backoff: { type: 'exponential', delay: WEBHOOK_JOB_BACKOFF_MS },
        removeOnComplete: { age: 24 * 3600, count: 1_000 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    );
  }
}
