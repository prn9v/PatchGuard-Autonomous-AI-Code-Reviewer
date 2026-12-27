import { getQueueToken } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Queue } from 'bullmq';
import { EVALUATION_QUEUE } from '../../shared/constants/evaluations';
import { PULL_REQUEST_IMPORT_QUEUE } from '../../shared/constants/pull-requests';
import { REVIEW_QUEUE } from '../../shared/constants/reviews';
import { WEBHOOK_QUEUE } from '../../shared/constants/webhooks';

const QUEUES = [WEBHOOK_QUEUE, REVIEW_QUEUE, PULL_REQUEST_IMPORT_QUEUE, EVALUATION_QUEUE];

export interface QueueState {
  name: string;
  workers: number;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

/** Reads how the background work is doing. */
@Injectable()
export class QueueMonitor {
  constructor(private readonly modules: ModuleRef) {}

  read(): Promise<QueueState[]> {
    return Promise.all(
      QUEUES.map(async (name) => {
        const queue = this.modules.get<Queue>(getQueueToken(name), { strict: false });
        const [workers, counts] = await Promise.all([
          queue.getWorkersCount(),
          queue.getJobCounts('waiting', 'active', 'delayed', 'failed'),
        ]);
        const { waiting = 0, active = 0, delayed = 0, failed = 0 } = counts;
        return { name, workers, waiting, active, delayed, failed };
      }),
    );
  }
}
