import { Injectable } from '@nestjs/common';
import { type AgentExecutionStatus, Prisma, type ReviewRun, ReviewRunStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ReviewEvent } from '../../shared/constants/reviews';
import type { ReviewEventInput } from './agents/agent';
import { ReviewStoppedError } from './review.errors';
import { ReviewNotifier } from './review-notifier.service';

/** Proof that this worker holds the review. It expires as soon as another attempt starts. */
export interface ReviewLease {
  reviewId: string;
  attempt: number;
  threadId: string;
}

export interface StepRecord {
  log: {
    agentName: string;
    inputSummary: string;
    outputSummary: string;
    executionTime: number;
    inputTokens: number;
    outputTokens: number;
    model: string | null;
    status: AgentExecutionStatus;
  };
  events: ReviewEventInput[];
  progress?: Prisma.InputJsonObject;
  persist?: (tx: Prisma.TransactionClient) => Promise<void>;
}

const ACTIVE: ReviewRunStatus[] = [ReviewRunStatus.PENDING, ReviewRunStatus.RUNNING];

/**
 * All writes that belong to a review. Each one first locks the review's row
 * and checks that the review is still in the expected state. A cancelled or
 * superseded review therefore never receives late results, and events are
 * numbered in the order in which they become visible.
 */
@Injectable()
export class ReviewStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: ReviewNotifier,
  ) {}

  /** Takes the review for this worker. Null when there is nothing left to do. */
  async claim(reviewId: string): Promise<{ lease: ReviewLease; resumed: boolean } | null> {
    const lease = await this.prisma.$transaction(async (tx) => {
      const run = await lock(tx, reviewId);
      if (!run || !ACTIVE.includes(run.status)) return null;
      const attempt = run.attempt + 1;
      const threadId = run.threadId ?? `${reviewId}:${attempt}`;
      await tx.reviewRun.update({
        where: { id: reviewId },
        data: {
          status: ReviewRunStatus.RUNNING,
          attempt,
          threadId,
          startedAt: run.startedAt ?? new Date(),
          completedAt: null,
          failureReason: null,
        },
      });
      const resumed = run.threadId !== null;
      await append(tx, reviewId, [
        { action: resumed ? ReviewEvent.ReviewResumed : ReviewEvent.ReviewStarted, details: { attempt } },
      ]);
      return { lease: { reviewId, attempt, threadId }, resumed };
    });
    if (lease) await this.notifier.notify(reviewId);
    return lease;
  }

  async isHeld({ reviewId, attempt }: ReviewLease): Promise<boolean> {
    const count = await this.prisma.reviewRun.count({
      where: { id: reviewId, attempt, status: ReviewRunStatus.RUNNING },
    });
    return count > 0;
  }

  async addEvents(lease: ReviewLease, events: ReviewEventInput[]): Promise<void> {
    await this.write(lease, (tx) => append(tx, lease.reviewId, events));
  }

  /** Stores the result of one agent step: records, execution log, events and progress together. */
  async recordStep(lease: ReviewLease, { log, events, progress, persist }: StepRecord): Promise<void> {
    const { reviewId } = lease;
    await this.write(lease, async (tx) => {
      await persist?.(tx);
      await tx.agentExecutionLog.create({ data: { reviewRunId: reviewId, ...log } });
      await append(tx, reviewId, events);
      if (progress) await tx.reviewRun.update({ where: { id: reviewId }, data: { progress } });
    });
  }

  async complete(lease: ReviewLease, summary: string, totalFindings: number, progress: Prisma.InputJsonObject): Promise<void> {
    const { reviewId } = lease;
    await this.write(lease, async (tx) => {
      await tx.reviewRun.update({
        where: { id: reviewId },
        data: { status: ReviewRunStatus.COMPLETED, completedAt: new Date(), summary, totalFindings, progress },
      });
      await append(tx, reviewId, [{ action: ReviewEvent.InvestigationCompleted, details: { totalFindings, summary } }]);
    });
  }

  /** Marks an active review as failed. Without a lease it applies to whichever attempt is current. */
  async fail(reviewId: string, reason: string, attempt?: number): Promise<void> {
    const failed = await this.prisma.$transaction(async (tx) => {
      const run = await lock(tx, reviewId);
      if (!run || !ACTIVE.includes(run.status) || (attempt !== undefined && run.attempt !== attempt)) return false;
      await tx.reviewRun.update({
        where: { id: reviewId },
        data: { status: ReviewRunStatus.FAILED, completedAt: new Date(), failureReason: reason },
      });
      await append(tx, reviewId, [{ action: ReviewEvent.ReviewFailed, details: { reason } }]);
      return true;
    });
    if (failed) await this.notifier.notify(reviewId);
  }

  /** Returns false when the review had already finished. */
  async cancel(reviewId: string): Promise<boolean> {
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const run = await lock(tx, reviewId);
      if (!run || !ACTIVE.includes(run.status)) return false;
      await tx.reviewRun.update({
        where: { id: reviewId },
        data: { status: ReviewRunStatus.CANCELLED, completedAt: new Date(), cancelledByUser: true },
      });
      await append(tx, reviewId, [{ action: ReviewEvent.ReviewCancelled, details: {} }]);
      return true;
    });
    if (cancelled) await this.notifier.notify(reviewId);
    return cancelled;
  }

  /**
   * Makes a finished review ready to run again. It continues from its last
   * checkpoint, unless `fromScratch` asks for a new investigation. The log and
   * history of earlier attempts are kept.
   */
  async reopen(reviewId: string, fromScratch: boolean): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const run = await lock(tx, reviewId);
      if (!run || ACTIVE.includes(run.status)) return;
      if (fromScratch) {
        await tx.finding.deleteMany({ where: { reviewRunId: reviewId } });
        await tx.investigationTask.deleteMany({ where: { reviewRunId: reviewId } });
      }
      await tx.reviewRun.update({
        where: { id: reviewId },
        data: {
          status: ReviewRunStatus.PENDING,
          startedAt: null,
          completedAt: null,
          cancelledByUser: false,
          failureReason: null,
          ...(fromScratch ? { threadId: null, progress: Prisma.DbNull, summary: null, totalFindings: 0 } : {}),
        },
      });
    });
  }

  private async write(lease: ReviewLease, work: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const run = await lock(tx, lease.reviewId);
        if (run?.status !== ReviewRunStatus.RUNNING || run.attempt !== lease.attempt) throw new ReviewStoppedError();
        await work(tx);
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
    await this.notifier.notify(lease.reviewId);
  }
}

type LockedRun = Pick<ReviewRun, 'status' | 'attempt' | 'threadId' | 'startedAt'>;

async function lock(tx: Prisma.TransactionClient, reviewId: string): Promise<LockedRun | undefined> {
  const rows = await tx.$queryRaw<LockedRun[]>`
    SELECT "status"::text AS "status", "attempt", "threadId", "startedAt"
    FROM "ReviewRun" WHERE "id" = ${reviewId}::uuid FOR UPDATE`;
  return rows[0];
}

async function append(tx: Prisma.TransactionClient, reviewRunId: string, events: ReviewEventInput[]): Promise<void> {
  // One by one, so that the sequence follows the order of the list.
  for (const { action, details } of events) {
    await tx.investigationHistory.create({ data: { reviewRunId, action, details } });
  }
}
