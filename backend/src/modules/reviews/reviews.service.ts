import { Injectable, NotFoundException } from '@nestjs/common';
import { ApprovalStatus, Prisma, PullRequest, PullRequestStatus, ReviewRunStatus } from '@prisma/client';
import { Paginated } from '../../common/dto/paginated';
import { toSkipTake } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { visibleRepositories } from '../../shared/utils/repository-visibility';
import type { ListReviewsDto } from './dto/list-reviews.dto';
import { reviewInclude, ReviewResponseDto } from './dto/review-response.dto';

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser, query: ListReviewsDto): Promise<Paginated<ReviewResponseDto>> {
    const where: Prisma.ReviewRunWhereInput = {
      status: query.status,
      pullRequestId: query.pullRequestId,
      pullRequest: {
        repositoryId: query.repositoryId,
        repository: visibleRepositories(user),
      },
    };
    const [runs, total] = await this.prisma.$transaction([
      this.prisma.reviewRun.findMany({
        where,
        include: reviewInclude,
        orderBy: [
          query.sortBy === 'completedAt'
            ? { completedAt: { sort: query.sortOrder, nulls: 'last' } }
            : { createdAt: query.sortOrder },
          { id: 'asc' },
        ],
        ...toSkipTake(query),
      }),
      this.prisma.reviewRun.count({ where }),
    ]);
    return new Paginated(
      runs.map((run) => ReviewResponseDto.fromRecord(run)),
      total,
      query,
    );
  }

  async get(user: AuthenticatedUser, id: string): Promise<ReviewResponseDto> {
    const run = await this.prisma.reviewRun.findFirst({
      where: { id, pullRequest: { repository: visibleRepositories(user) } },
      include: reviewInclude,
    });
    if (!run) throw new NotFoundException('Review not found');
    return ReviewResponseDto.fromRecord(run);
  }

  /**
   * Makes the review runs match the pull request's current state. Safe to repeat:
   * a commit never gets a second run, however many webhooks mention it.
   * Returns the run that is waiting for an investigation, if there is one.
   */
  async reconcile(tx: Prisma.TransactionClient, pullRequest: PullRequest): Promise<string | null> {
    const { id: pullRequestId, commitSha } = pullRequest;
    const isOpen = pullRequest.status === PullRequestStatus.OPEN;

    // Work that no longer matters: older commits, or everything once the PR is closed.
    await tx.reviewRun.updateMany({
      where: {
        pullRequestId,
        status: { in: [ReviewRunStatus.PENDING, ReviewRunStatus.RUNNING, ReviewRunStatus.AWAITING_APPROVAL] },
        ...(isOpen ? { commitSha: { not: commitSha } } : {}),
      },
      data: { status: ReviewRunStatus.CANCELLED, completedAt: new Date() },
    });
    // Nobody can approve a review that was cancelled.
    await tx.approvalRequest.updateMany({
      where: { status: ApprovalStatus.PENDING, reviewRun: { pullRequestId, status: ReviewRunStatus.CANCELLED } },
      data: { status: ApprovalStatus.CANCELLED, decidedAt: new Date() },
    });
    if (!isOpen) return null;

    const run = await tx.reviewRun.upsert({
      where: { pullRequestId_commitSha: { pullRequestId, commitSha } },
      create: { pullRequestId, commitSha },
      update: {},
    });
    const revive = run.status === ReviewRunStatus.CANCELLED && !run.cancelledByUser;
    if (revive) {
      // Reopened, or force-pushed back to an earlier commit.
      await tx.reviewRun.update({
        where: { id: run.id },
        data: { status: ReviewRunStatus.PENDING, startedAt: null, completedAt: null },
      });
    }
    if (pullRequest.currentReviewRunId !== run.id) {
      await tx.pullRequest.update({
        where: { id: pullRequestId },
        data: { currentReviewRunId: run.id },
      });
    }
    return revive || run.status === ReviewRunStatus.PENDING ? run.id : null;
  }
}
