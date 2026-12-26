import { Injectable, Logger } from '@nestjs/common';
import { ApprovalStatus, PullRequestStatus, ReviewRunStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ReviewQueueService } from '../reviews/review-queue.service';
import { CheckpointService } from './checkpoint/checkpoint.service';
import { ReviewStore } from './review-store.service';

const BATCH_SIZE = 100;
/** Failed reviews can continue from their checkpoint for this long. */
const KEEP_CHECKPOINTS_MS = 7 * 24 * 3600 * 1_000;

/** Queues reviews whose job was lost, ends approvals that nobody answered, and removes checkpoints that are no longer useful. */
@Injectable()
export class ReviewRecoveryService {
  private readonly logger = new Logger(ReviewRecoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: ReviewQueueService,
    private readonly checkpoints: CheckpointService,
    private readonly store: ReviewStore,
  ) {}

  async recover(now = Date.now()): Promise<void> {
    await this.expireApprovals(now);
    if (this.queue.enabled) await this.queueUnfinished();
    await this.removeOldCheckpoints(now);
  }

  /** The paused graph then continues to its end without publishing anything. */
  private async expireApprovals(now: number): Promise<void> {
    const overdue = await this.prisma.approvalRequest.findMany({
      where: { status: ApprovalStatus.PENDING, expiresAt: { lt: new Date(now) } },
      take: BATCH_SIZE,
      select: { id: true, reviewRunId: true },
    });
    for (const { id, reviewRunId } of overdue) {
      const expired = await this.store.decide(reviewRunId, id, { action: 'EXPIRE' }, null);
      if (expired) this.logger.log(`The approval request ${id} of review ${reviewRunId} expired`);
    }
  }

  /** Reviews that already have a live job are left alone, because the job id is the review id. */
  private async queueUnfinished(): Promise<void> {
    const runs = await this.prisma.reviewRun.findMany({
      where: {
        status: { in: [ReviewRunStatus.PENDING, ReviewRunStatus.RUNNING] },
        currentFor: { status: PullRequestStatus.OPEN, repository: { isActive: true, installationId: { not: null } } },
      },
      orderBy: { createdAt: 'asc' },
      take: BATCH_SIZE,
      select: { id: true },
    });
    for (const { id } of runs) await this.queue.enqueue(id);
  }

  /** Checkpoints contain parts of the reviewed diff, so they are not kept for ever. */
  private async removeOldCheckpoints(now: number): Promise<void> {
    const runs = await this.prisma.reviewRun.findMany({
      where: {
        threadId: { not: null },
        OR: [
          { status: ReviewRunStatus.COMPLETED },
          {
            status: { in: [ReviewRunStatus.FAILED, ReviewRunStatus.CANCELLED] },
            completedAt: { lt: new Date(now - KEEP_CHECKPOINTS_MS) },
          },
        ],
      },
      take: BATCH_SIZE,
      select: { id: true, threadId: true, status: true },
    });
    for (const { id, threadId, status } of runs) {
      // Only if it was not started again in the meantime.
      const { count } = await this.prisma.reviewRun.updateMany({
        where: { id, threadId, status },
        data: { threadId: null },
      });
      if (count > 0 && threadId) await this.checkpoints.deleteThread(threadId);
    }
    if (runs.length > 0) this.logger.debug(`Removed the checkpoints of ${runs.length} finished reviews`);
  }
}
