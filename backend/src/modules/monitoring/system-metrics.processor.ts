import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { runJobInContext } from '../../common/logging/request-context';
import { RECORD_METRICS_JOB, SYSTEM_METRICS_QUEUE } from '../../shared/constants/monitoring';
import { errorMessage } from '../../shared/utils/errors';
import { SystemMetricsService } from './system-metrics.service';

const INTERVAL_MS = 60_000;

/** Runs through the queue, so that several API processes together record each minute once. */
@Processor(SYSTEM_METRICS_QUEUE)
export class SystemMetricsProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(SystemMetricsProcessor.name);

  constructor(
    @InjectQueue(SYSTEM_METRICS_QUEUE) private readonly queue: Queue,
    private readonly metrics: SystemMetricsService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    this.queue
      .upsertJobScheduler(
        RECORD_METRICS_JOB,
        { every: INTERVAL_MS },
        { name: RECORD_METRICS_JOB, opts: { removeOnComplete: true, removeOnFail: 10 } },
      )
      .catch((error: unknown) => this.logger.error(`Could not schedule the system metrics: ${errorMessage(error)}`));
  }

  async process(job: Job<{ requestId?: string }>): Promise<void> {
    await runJobInContext(job, () => this.metrics.record());
  }
}
