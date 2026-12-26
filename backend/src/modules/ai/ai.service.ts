import { ConflictException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { FindingStatus, PullRequestStatus, ReviewRunStatus } from '@prisma/client';
import { Paginated } from '../../common/dto/paginated';
import { PaginationQueryDto, toSkipTake } from '../../common/dto/pagination-query.dto';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../prisma/prisma.service';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { visibleRepositories } from '../../shared/utils/repository-visibility';
import type { ReviewResponseDto } from '../reviews/dto/review-response.dto';
import { ReviewQueueService } from '../reviews/review-queue.service';
import { ReviewsService } from '../reviews/reviews.service';
import type { ListFindingsDto, StartReviewDto } from './dto/investigation-query.dto';
import {
  AgentLogDto,
  findingInclude,
  FindingResponseDto,
  HistoryEntryDto,
  InvestigationResponseDto,
  InvestigationTaskDto,
} from './dto/investigation-response.dto';
import { verificationInclude, VerificationRunDto } from './dto/verification-response.dto';
import type { ReviewProgress } from './graph/progress';
import { ReviewStore } from './review-store.service';

const MAX_HISTORY = 200;

/** Starts, cancels and shows investigations. The work itself happens in the queue. */
@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reviews: ReviewsService,
    private readonly queue: ReviewQueueService,
    private readonly store: ReviewStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Queues the review of the head commit. A failed or cancelled one continues where it stopped. */
  async start(user: AuthenticatedUser, pullRequestId: string, { restart }: StartReviewDto): Promise<ReviewResponseDto> {
    const pullRequest = await this.prisma.pullRequest.findFirst({
      where: { id: pullRequestId, repository: visibleRepositories(user) },
      include: { currentReviewRun: true, repository: { select: { isActive: true, installationId: true } } },
    });
    if (!pullRequest) throw new NotFoundException('Pull request not found');
    if (!this.queue.enabled) throw new ServiceUnavailableException('Gemini is not configured on this server');
    if (pullRequest.status !== PullRequestStatus.OPEN) {
      throw new ConflictException('Only open pull requests can be reviewed');
    }
    const { isActive, installationId } = pullRequest.repository;
    if (!isActive || installationId === null) throw new ConflictException('The repository is not connected');
    const run = pullRequest.currentReviewRun;
    if (!run) throw new ConflictException('This pull request has no review yet');
    if (run.status === ReviewRunStatus.COMPLETED && !restart) {
      throw new ConflictException('This commit was already reviewed. Set restart to review it again.');
    }

    if (run.status === ReviewRunStatus.AWAITING_APPROVAL && !restart) {
      throw new ConflictException('This review waits for a decision. Set restart to review the commit again.');
    }

    await this.store.reopen(run.id, restart);
    try {
      await this.queue.enqueue(run.id);
    } catch {
      throw new ServiceUnavailableException('The review queue is not available. The review will start later.');
    }
    return this.reviews.get(user, run.id);
  }

  async cancel(user: AuthenticatedUser, reviewId: string): Promise<ReviewResponseDto> {
    await this.reviews.get(user, reviewId);
    if (!(await this.store.cancel(reviewId))) throw new ConflictException('This review has already finished');
    return this.reviews.get(user, reviewId);
  }

  async findings(user: AuthenticatedUser, reviewId: string, query: ListFindingsDto): Promise<Paginated<FindingResponseDto>> {
    await this.reviews.get(user, reviewId);
    const { status, severity, category, sortOrder } = query;
    const where = { reviewRunId: reviewId, status, severity, category };
    const [findings, total] = await this.prisma.$transaction([
      this.prisma.finding.findMany({
        where,
        // The enum starts with CRITICAL, so descending importance is ascending order.
        orderBy: [{ severity: sortOrder === 'desc' ? 'asc' : 'desc' }, { confidence: sortOrder }, { id: 'asc' }],
        include: findingInclude,
        ...toSkipTake(query),
      }),
      this.prisma.finding.count({ where }),
    ]);
    return new Paginated(findings.map(FindingResponseDto.from), total, query);
  }

  async investigation(user: AuthenticatedUser, reviewId: string): Promise<InvestigationResponseDto> {
    await this.reviews.get(user, reviewId);
    const where = { reviewRunId: reviewId };
    const [run, tasks, history, counts, tokens] = await Promise.all([
      this.prisma.reviewRun.findUniqueOrThrow({ where: { id: reviewId } }),
      this.prisma.investigationTask.findMany({
        where,
        orderBy: [{ iteration: 'asc' }, { priority: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.investigationHistory.findMany({ where, orderBy: { sequence: 'desc' }, take: MAX_HISTORY }),
      this.prisma.finding.groupBy({ by: ['status'], where, _count: true }),
      this.prisma.agentExecutionLog.aggregate({ where, _sum: { inputTokens: true, outputTokens: true } }),
    ]);
    const countOf = (status: FindingStatus) => counts.find((entry) => entry.status === status)?._count ?? 0;
    const inputTokens = tokens._sum.inputTokens ?? 0;
    const outputTokens = tokens._sum.outputTokens ?? 0;
    return {
      reviewId,
      status: run.status,
      progress: run.progress as unknown as ReviewProgress | null,
      maxIterations: this.config.investigation.maxIterations,
      tasks: tasks.map(InvestigationTaskDto.from),
      history: history.reverse().map(HistoryEntryDto.from),
      findings: {
        candidates: countOf(FindingStatus.CANDIDATE),
        accepted: countOf(FindingStatus.ACCEPTED),
        rejected: countOf(FindingStatus.REJECTED),
      },
      tokenUsage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
    };
  }

  async verification(user: AuthenticatedUser, reviewId: string): Promise<VerificationRunDto[]> {
    await this.reviews.get(user, reviewId);
    const runs = await this.prisma.verificationRun.findMany({
      where: { reviewRunId: reviewId },
      include: verificationInclude,
      orderBy: [{ target: 'asc' }, { projectRoot: 'asc' }],
    });
    return runs.map(VerificationRunDto.from);
  }

  async logs(user: AuthenticatedUser, reviewId: string, query: PaginationQueryDto): Promise<Paginated<AgentLogDto>> {
    await this.reviews.get(user, reviewId);
    const where = { reviewRunId: reviewId };
    const [logs, total] = await this.prisma.$transaction([
      this.prisma.agentExecutionLog.findMany({
        where,
        orderBy: [{ createdAt: query.sortOrder }, { id: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.agentExecutionLog.count({ where }),
    ]);
    return new Paginated(logs.map(AgentLogDto.from), total, query);
  }
}
