import { Injectable, Logger } from '@nestjs/common';
import { WebhookProcessingStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { WebhookQueueService } from './webhook-queue.service';

const UNQUEUED_AFTER_MS = 60_000;
/** Longer than all retries of one job together. */
const STUCK_AFTER_MS = 30 * 60_000;
const MAX_TOTAL_ATTEMPTS = 20;
const BATCH_SIZE = 200;

/** Picks up events that were stored while Redis was down or whose job was lost. */
@Injectable()
export class WebhookRecoveryService {
  private readonly logger = new Logger(WebhookRecoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: WebhookQueueService,
  ) {}

  async recover(now = Date.now()): Promise<number> {
    const stuck = {
      processingStatus: {
        in: [WebhookProcessingStatus.QUEUED, WebhookProcessingStatus.PROCESSING],
      },
      receivedAt: { lt: new Date(now - STUCK_AFTER_MS) },
    };
    // An event that keeps crashing its worker must not come back forever.
    await this.prisma.webhookEvent.updateMany({
      where: { ...stuck, attempts: { gte: MAX_TOTAL_ATTEMPTS } },
      data: {
        processingStatus: WebhookProcessingStatus.FAILED,
        lastError: 'Gave up after repeated interruptions',
        processedAt: new Date(now),
      },
    });
    const events = await this.prisma.webhookEvent.findMany({
      where: {
        OR: [
          {
            processingStatus: WebhookProcessingStatus.RECEIVED,
            receivedAt: { lt: new Date(now - UNQUEUED_AFTER_MS) },
          },
          stuck,
        ],
      },
      orderBy: { receivedAt: 'asc' },
      take: BATCH_SIZE,
      select: { id: true },
    });
    for (const { id } of events) await this.queue.enqueue(id);
    if (events.length > 0) this.logger.warn(`Checked ${events.length} unfinished webhook events`);
    return events.length;
  }
}
