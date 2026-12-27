import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type PublishedReview, PublicationStatus } from '@prisma/client';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../prisma/prisma.service';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { errorMessage } from '../../shared/utils/errors';
import type { FindingVerification } from '../ai/state/investigation.types';
import { GithubApiError } from '../github/github-api.error';
import { GithubApiService, type PullRequestRef } from '../github/github-api.service';
import type { GithubReviewResponse } from '../github/github.types';
import { type ComposedReview, composeReview, type PublishableFinding, type ReviewContent } from './review-composer';

/** GitHub may take a moment to list a review whose creation was interrupted. */
const RECHECK_DELAYS_MS = [1_000, 3_000];

const NEEDS_PERMISSION =
  'GitHub did not allow PatchGuard to publish the review. The GitHub App needs the permission “Pull requests: Read and write”, and the installation has to accept it.';

/** The review cannot be published in its current form. The message is shown to people. */
export class PublicationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PublicationError';
  }
}

export interface PublicationRequest {
  reviewRunId: string;
  approvalRequestId: string;
  ref: PullRequestRef;
  commitSha: string;
  /** Writes while the caller still holds the review, and throws when it does not. */
  record: (work: (tx: Prisma.TransactionClient) => Promise<void>) => Promise<void>;
  signal: AbortSignal;
}

/** Puts an approved review on GitHub, at most once for each approval. */
@Injectable()
export class ReviewPublisherService {
  private readonly logger = new Logger(ReviewPublisherService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubApiService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** What would be published, based on the diff that was reviewed. */
  async preview(reviewRunId: string): Promise<ComposedReview> {
    const { pullRequest } = await this.prisma.reviewRun.findUniqueOrThrow({
      where: { id: reviewRunId },
      select: { pullRequest: { select: { files: true } } },
    });
    return composeReview(await this.contentOf(reviewRunId, pullRequest.files));
  }

  /**
   * The row is written before GitHub is called, and its id is part of the
   * review. Before every attempt GitHub is asked whether a review with that id
   * exists, so an interrupted attempt is noticed instead of repeated.
   */
  async publish(request: PublicationRequest): Promise<PublishedReview> {
    const { approvalRequestId, ref, commitSha } = request;
    const earlier = await this.prisma.publishedReview.findUnique({ where: { approvalRequestId } });
    if (earlier?.reviewStatus === PublicationStatus.PUBLISHED) return earlier;
    const id = earlier?.id ?? randomUUID();
    try {
      const existing = earlier && (await this.findOnGithub(ref, id));
      if (existing) return await this.finish(request, id, existing);

      let composed = await this.compose(request);
      const body = () => `${composed.body}\n\n${markerOf(id)}`;
      await this.reserve(request, id, body(), composed.comments);
      try {
        return await this.finish(request, id, await this.create(request, id, body(), composed.comments));
      } catch (error) {
        // GitHub created nothing, because it does not accept one of the positions. The summary needs none.
        if (!(error instanceof GithubApiError && error.status === 422) || composed.comments.length === 0) throw error;
        composed = composeReview(await this.contentOf(request.reviewRunId, []));
        await this.reserve(request, id, body(), []);
        return await this.finish(request, id, await this.create(request, id, body(), []));
      }
    } catch (error) {
      request.signal.throwIfAborted();
      const reason = describeFailure(error);
      this.logger.warn(`Review ${request.reviewRunId} of ${commitSha} was not published: ${errorMessage(error)}`);
      // An attempt that will be repeated stays open.
      const retryable = error instanceof GithubApiError && error.retryable;
      await request.record(async (tx) => {
        await tx.publishedReview.updateMany({
          where: { id, reviewStatus: PublicationStatus.PUBLISHING },
          data: { reviewStatus: retryable ? PublicationStatus.PUBLISHING : PublicationStatus.FAILED, failureReason: reason },
        });
      });
      if (error instanceof GithubApiError && error.status === 403 && !error.retryable) throw new PublicationError(NEEDS_PERMISSION);
      throw error;
    }
  }

  /** Checks the pull request on GitHub as it is now, not as it was when the review started. */
  private async compose({ reviewRunId, ref, commitSha }: PublicationRequest): Promise<ComposedReview> {
    const pull = await this.github.getPullRequest(ref);
    if (pull.state !== 'open') throw new PublicationError('The pull request is not open any more.');
    if (pull.head.sha !== commitSha) throw new PublicationError('The pull request has a newer commit.');
    const composed = composeReview(await this.contentOf(reviewRunId, await this.github.listPullRequestFiles(ref)));
    if (composed.comments.length + composed.inSummary.length === 0) {
      throw new PublicationError('No finding has enough evidence to be published.');
    }
    return composed;
  }

  private async create({ ref, commitSha, signal }: PublicationRequest, id: string, body: string, comments: ComposedReview['comments']): Promise<GithubReviewResponse> {
    signal.throwIfAborted();
    try {
      return await this.github.createReview(ref, {
        commit_id: commitSha,
        event: 'COMMENT',
        body,
        comments: comments.map(({ findingId: _finding, ...comment }) => comment),
      });
    } catch (error) {
      if (!(error instanceof GithubApiError)) throw error;
      if (error.status !== undefined && error.status < 500) throw error;
      // The answer was lost, but GitHub may have created the review all the same.
      for (const delay of RECHECK_DELAYS_MS) {
        await sleep(delay, undefined, { signal });
        const existing = await this.findOnGithub(ref, id);
        if (existing) return existing;
      }
      throw error;
    }
  }

  private async findOnGithub(ref: PullRequestRef, id: string): Promise<GithubReviewResponse | undefined> {
    const reviews = await this.github.listReviews(ref);
    return reviews.find(({ body }) => body?.includes(markerOf(id)));
  }

  private async reserve(
    { reviewRunId, approvalRequestId, record }: PublicationRequest,
    id: string,
    body: string,
    comments: ComposedReview['comments'],
  ): Promise<void> {
    const data = { body, comments: comments as unknown as Prisma.InputJsonValue, reviewStatus: PublicationStatus.PUBLISHING, failureReason: null };
    await record(async (tx) => {
      await tx.publishedReview.upsert({
        where: { approvalRequestId },
        create: { id, reviewRunId, approvalRequestId, ...data },
        update: data,
      });
    });
  }

  /** The review is on GitHub now. That is recorded even if someone cancelled in the meantime. */
  private async finish({ approvalRequestId }: PublicationRequest, id: string, review: GithubReviewResponse): Promise<PublishedReview> {
    const { decidedBy } = await this.prisma.approvalRequest.findUniqueOrThrow({ where: { id: approvalRequestId } });
    const published = await this.prisma.publishedReview.update({
      where: { id },
      data: {
        githubReviewId: BigInt(review.id),
        htmlUrl: review.html_url,
        reviewStatus: PublicationStatus.PUBLISHED,
        failureReason: null,
        publishedAt: review.submitted_at ? new Date(review.submitted_at) : new Date(),
        publishedBy: decidedBy,
      },
    });
    this.logger.log(`Published GitHub review ${review.id} for approval ${approvalRequestId}`);
    return published;
  }

  private async contentOf(reviewRunId: string, files: ReviewContent['files']): Promise<ReviewContent> {
    const [findings, verifications, patches] = await Promise.all([
      this.prisma.finding.findMany({ where: { reviewRunId, status: 'ACCEPTED' }, orderBy: { id: 'asc' } }),
      this.prisma.verificationResult.findMany({ where: { kind: 'FINDING', verificationRun: { reviewRunId } } }),
      this.prisma.suggestedPatch.findMany({ where: { reviewRunId, status: 'APPROVED' } }),
    ]);
    return {
      findings: findings as unknown as PublishableFinding[],
      verifications: verifications.flatMap(({ findingId, status, output }) =>
        findingId ? [{ findingId, status: status as FindingVerification['status'], explanation: output ?? '' }] : [],
      ),
      patches,
      files,
      minConfidence: this.config.publishing.minConfidence,
    };
  }
}

const markerOf = (id: string): string => `<!-- patchguard:review=${id} -->`;

function describeFailure(error: unknown): string {
  if (error instanceof PublicationError) return error.message;
  if (error instanceof GithubApiError) {
    if (error.status === 403 && !error.retryable) return NEEDS_PERMISSION;
    if (error.status === 422) return 'GitHub rejected the review as invalid.';
    return error.retryable ? 'GitHub did not answer, or its request limit was reached.' : `GitHub refused the review (${error.status}).`;
  }
  return 'An unexpected error occurred.';
}
