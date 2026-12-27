import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnApplicationBootstrap } from '@nestjs/common';
import { WebhookProcessingStatus } from '@prisma/client';
import { Job, Queue, UnrecoverableError } from 'bullmq';
import { runJobInContext } from '../../common/logging/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { RECOVER_WEBHOOKS_JOB, WEBHOOK_QUEUE } from '../../shared/constants/webhooks';
import { errorMessage } from '../../shared/utils/errors';
import { GithubApiError } from '../github/github-api.error';
import { WebhookHandlerService } from './webhook-handler.service';
import { InvalidPayloadError } from './webhook-payloads';
import type { WebhookJobData } from './webhook-queue.service';
import { WebhookRecoveryService } from './webhook-recovery.service';

const RECOVERY_INTERVAL_MS = 60_000;
const FINISHED: WebhookProcessingStatus[] = [
  WebhookProcessingStatus.PROCESSED,
  WebhookProcessingStatus.IGNORED,
];

@Processor(WEBHOOK_QUEUE, { concurrency: 5 })
export class WebhookProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(WebhookProcessor.name);

  constructor(
    @InjectQueue(WEBHOOK_QUEUE) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly handler: WebhookHandlerService,
    private readonly recovery: WebhookRecoveryService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: the API must be able to start while Redis is down.
    this.queue
      .upsertJobScheduler(
        RECOVER_WEBHOOKS_JOB,
        { every: RECOVERY_INTERVAL_MS },
        { name: RECOVER_WEBHOOKS_JOB, opts: { removeOnComplete: true, removeOnFail: 10 } },
      )
      .catch((error: unknown) =>
        this.logger.error(`Could not schedule webhook recovery: ${errorMessage(error)}`),
      );
  }

  async process(job: Job<WebhookJobData>): Promise<void> {
    await runJobInContext(job, () => this.handle(job));
  }

  private async handle(job: Job<WebhookJobData>): Promise<void> {
    if (job.name === RECOVER_WEBHOOKS_JOB) {
      await this.recovery.recover();
      return;
    }
    await this.processEvent(job);
  }

  private async processEvent(job: Job<WebhookJobData>): Promise<void> {
    const { eventId: id } = job.data;
    const event = await this.prisma.webhookEvent.findUnique({ where: { id } });
    if (!event || FINISHED.includes(event.processingStatus)) return;

    await this.prisma.webhookEvent.update({
      where: { id },
      data: { processingStatus: WebhookProcessingStatus.PROCESSING, attempts: { increment: 1 } },
    });
    try {
      const result = await this.handler.handle(event);
      await this.prisma.webhookEvent.update({
        where: { id },
        data: {
          processingStatus:
            result === 'processed' ? WebhookProcessingStatus.PROCESSED : WebhookProcessingStatus.IGNORED,
          processedAt: new Date(),
          lastError: null,
        },
      });
    } catch (error) {
      await this.recordFailure(job, error);
    }
  }

  private async recordFailure(job: Job<WebhookJobData>, error: unknown): Promise<never> {
    const { eventId: id } = job.data;
    const message = errorMessage(error);
    const permanent = isPermanent(error);
    const lastTry = permanent || job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    this.logger.warn(`Webhook event ${id} ${lastTry ? 'failed' : 'will be retried'}: ${message}`);

    await this.prisma.webhookEvent.update({
      where: { id },
      data: {
        processingStatus: lastTry ? WebhookProcessingStatus.FAILED : WebhookProcessingStatus.QUEUED,
        lastError: message.slice(0, 1_000),
        processedAt: lastTry ? new Date() : null,
      },
    });
    throw permanent ? new UnrecoverableError(message) : error;
  }
}

function isPermanent(error: unknown): boolean {
  return error instanceof InvalidPayloadError || (error instanceof GithubApiError && !error.retryable);
}
