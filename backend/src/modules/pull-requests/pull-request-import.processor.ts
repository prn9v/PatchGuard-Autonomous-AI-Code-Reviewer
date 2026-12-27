import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { runJobInContext } from '../../common/logging/request-context';
import type { AppConfig } from '../../config/configuration';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { IMPORT_PULL_REQUESTS_JOB, PULL_REQUEST_IMPORT_QUEUE } from '../../shared/constants/pull-requests';
import { errorMessage } from '../../shared/utils/errors';
import { PullRequestImportService } from './pull-request-import.service';

/** Imports open pull requests at a regular interval. */
@Processor(PULL_REQUEST_IMPORT_QUEUE)
export class PullRequestImportProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(PullRequestImportProcessor.name);

  constructor(
    @InjectQueue(PULL_REQUEST_IMPORT_QUEUE) private readonly queue: Queue,
    private readonly imports: PullRequestImportService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: the API must be able to start while Redis is down.
    this.schedule().catch((error: unknown) =>
      this.logger.error(`Could not schedule the pull request import: ${errorMessage(error)}`),
    );
  }

  async process(job: Job<{ requestId?: string }>): Promise<void> {
    await runJobInContext(job, () => this.imports.importAll());
  }

  private async schedule(): Promise<void> {
    const { importIntervalMinutes } = this.config.github;
    if (importIntervalMinutes === 0) {
      await this.queue.removeJobScheduler(IMPORT_PULL_REQUESTS_JOB);
      return;
    }
    await this.queue.upsertJobScheduler(
      IMPORT_PULL_REQUESTS_JOB,
      { every: importIntervalMinutes * 60_000 },
      { name: IMPORT_PULL_REQUESTS_JOB, opts: { removeOnComplete: true, removeOnFail: 10 } },
    );
  }
}
