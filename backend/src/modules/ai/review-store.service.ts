import { Injectable } from '@nestjs/common';
import { type AgentExecutionStatus, type ApprovalRequest, ApprovalStatus, Prisma, PublicationStatus, type ReviewRun, ReviewRunStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ReviewEvent } from '../../shared/constants/reviews';
import type { ReviewEventInput } from './agents/agent';
import { ReviewStoppedError } from './review.errors';
import { ReviewNotifier } from './review-notifier.service';
import type { ApprovalDecision, WorkflowStatus } from './state/investigation.types';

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

/** A worker is on it, or will be. */
const ACTIVE: ReviewRunStatus[] = [ReviewRunStatus.PENDING, ReviewRunStatus.RUNNING];
const UNFINISHED: ReviewRunStatus[] = [...ACTIVE, ReviewRunStatus.AWAITING_APPROVAL];

const DECIDED: Record<ApprovalDecision['action'], ApprovalStatus> = {
  APPROVE: ApprovalStatus.APPROVED,
  REJECT: ApprovalStatus.REJECTED,
  EDIT: ApprovalStatus.EDITED,
  GENERATE_PATCHES: ApprovalStatus.PATCHES_REQUESTED,
  REINVESTIGATE: ApprovalStatus.REINVESTIGATION_REQUESTED,
  EXPIRE: ApprovalStatus.EXPIRED,
};
/** What the dashboard shows until the next step has finished. */
const NEXT_STAGE: Partial<Record<ApprovalDecision['action'], WorkflowStatus>> = {
  APPROVE: 'PUBLISHING',
  GENERATE_PATCHES: 'GENERATING_FIXES',
  REINVESTIGATE: 'EXPLORING',
};
/** These lead to another request, on behalf of the same person. */
const CONTINUES: ApprovalStatus[] = [
  ApprovalStatus.EDITED,
  ApprovalStatus.PATCHES_REQUESTED,
  ApprovalStatus.REINVESTIGATION_REQUESTED,
];

export interface ReviewResults {
  summary: string;
  totalFindings: number;
  progress: Prisma.InputJsonObject;
}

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

  /** For writes in the middle of a step. */
  async record(lease: ReviewLease, work: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
    await this.write(lease, work);
  }

  async isPending(reviewId: string): Promise<boolean> {
    return (await this.prisma.reviewRun.count({ where: { id: reviewId, status: ReviewRunStatus.PENDING } })) > 0;
  }

  /** Returns the open approval request, or creates the next one. */
  async requestApproval(lease: ReviewLease, timeoutMs: number): Promise<string> {
    const { reviewId } = lease;
    let id = '';
    await this.write(lease, async (tx) => {
      const last = await latestApproval(tx, reviewId);
      const request =
        last?.status === ApprovalStatus.PENDING
          ? last
          : await tx.approvalRequest.create({
              data: {
                reviewRunId: reviewId,
                revision: (last?.revision ?? 0) + 1,
                requestedBy: last && CONTINUES.includes(last.status) ? last.decidedBy : null,
                expiresAt: new Date(Date.now() + timeoutMs),
              },
            });
      id = request.id;
    });
    return id;
  }

  /** Hands the review to a person. The worker is free afterwards. */
  async pause(lease: ReviewLease, { summary, totalFindings, progress }: ReviewResults): Promise<void> {
    const { reviewId } = lease;
    await this.write(lease, async (tx) => {
      const request = await latestApproval(tx, reviewId);
      await tx.reviewRun.update({
        where: { id: reviewId },
        data: { status: ReviewRunStatus.AWAITING_APPROVAL, summary, totalFindings, progress },
      });
      await append(tx, reviewId, [
        { action: ReviewEvent.ApprovalRequested, details: { revision: request?.revision ?? 1, findings: totalFindings, summary } },
      ]);
    });
  }

  /** The answer to the last approval request, or null while there is none. */
  async answer(reviewId: string): Promise<{ id: string; status: ApprovalStatus; decision: ApprovalDecision | null } | null> {
    const last = await latestApproval(this.prisma, reviewId);
    return last && { id: last.id, status: last.status, decision: last.decision as unknown as ApprovalDecision | null };
  }

  /**
   * Stores a decision and makes the review ready to continue. Returns false
   * when the request is not the open one any more, so of several decisions
   * that arrive together exactly one counts.
   */
  async decide(reviewId: string, approvalId: string, decision: ApprovalDecision, userId: string | null): Promise<boolean> {
    const decided = await this.prisma.$transaction(async (tx) => {
      const request = await openApproval(tx, reviewId, approvalId);
      if (!request) return false;
      const status = DECIDED[decision.action];
      const now = new Date();
      await tx.approvalRequest.update({
        where: { id: approvalId },
        data: {
          status,
          decision: decision as unknown as Prisma.InputJsonValue,
          decidedBy: userId,
          decidedAt: now,
          approvedAt: status === ApprovalStatus.APPROVED ? now : null,
          rejectedAt: status === ApprovalStatus.REJECTED ? now : null,
        },
      });
      const { progress } = await tx.reviewRun.findUniqueOrThrow({ where: { id: reviewId }, select: { progress: true } });
      const stage = NEXT_STAGE[decision.action];
      await tx.reviewRun.update({
        where: { id: reviewId },
        data: {
          status: ReviewRunStatus.PENDING,
          failureReason: null,
          ...(stage && progress ? { progress: { ...(progress as Prisma.JsonObject), stage } } : {}),
        },
      });
      await append(tx, reviewId, [{ action: ReviewEvent.ApprovalDecided, details: { decision: decision.action, revision: request.revision } }]);
      return true;
    });
    if (decided) await this.notifier.notify(reviewId);
    return decided;
  }

  /** For changes that belong to an open request, such as choosing a patch. Returns false when it is not open any more. */
  async whileAwaiting(reviewId: string, approvalId: string, work: (tx: Prisma.TransactionClient) => Promise<ReviewEventInput[]>): Promise<boolean> {
    const done = await this.prisma.$transaction(async (tx) => {
      if (!(await openApproval(tx, reviewId, approvalId))) return false;
      await append(tx, reviewId, await work(tx));
      return true;
    });
    if (done) await this.notifier.notify(reviewId);
    return done;
  }

  async complete(lease: ReviewLease, { summary, totalFindings, progress }: ReviewResults): Promise<void> {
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
      await tx.publishedReview.updateMany({
        where: { reviewRunId: reviewId, reviewStatus: PublicationStatus.PUBLISHING },
        data: { reviewStatus: PublicationStatus.FAILED, failureReason: reason },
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
      if (!run || !UNFINISHED.includes(run.status)) return false;
      await cancelApprovals(tx, reviewId);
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
   * Makes a finished or paused review ready to run again. It continues from its last
   * checkpoint, unless `fromScratch` asks for a new investigation. The log and
   * history of earlier attempts are kept.
   */
  async reopen(reviewId: string, fromScratch: boolean): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const run = await lock(tx, reviewId);
      if (!run || (fromScratch ? ACTIVE : UNFINISHED).includes(run.status)) return;
      if (fromScratch) {
        await cancelApprovals(tx, reviewId);
        // Patches and the verdicts about findings go with their findings.
        await tx.verificationRun.deleteMany({ where: { reviewRunId: reviewId } });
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

const latestApproval = (tx: Prisma.TransactionClient, reviewRunId: string): Promise<ApprovalRequest | null> =>
  tx.approvalRequest.findFirst({ where: { reviewRunId }, orderBy: { revision: 'desc' } });

/** The lock on the review makes decisions that arrive together wait for each other. */
async function openApproval(tx: Prisma.TransactionClient, reviewId: string, approvalId: string): Promise<ApprovalRequest | null> {
  const run = await lock(tx, reviewId);
  if (run?.status !== ReviewRunStatus.AWAITING_APPROVAL) return null;
  return tx.approvalRequest.findFirst({ where: { id: approvalId, reviewRunId: reviewId, status: ApprovalStatus.PENDING } });
}

async function cancelApprovals(tx: Prisma.TransactionClient, reviewRunId: string): Promise<void> {
  await tx.approvalRequest.updateMany({
    where: { reviewRunId, status: ApprovalStatus.PENDING },
    data: { status: ApprovalStatus.CANCELLED, decidedAt: new Date() },
  });
}

async function append(tx: Prisma.TransactionClient, reviewRunId: string, events: ReviewEventInput[]): Promise<void> {
  // One by one, so that the sequence follows the order of the list.
  for (const { action, details } of events) {
    await tx.investigationHistory.create({ data: { reviewRunId, action, details } });
  }
}
