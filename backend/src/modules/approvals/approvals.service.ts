import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApprovalStatus, type Finding, PatchStatus, ReviewRunStatus } from '@prisma/client';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../prisma/prisma.service';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { ReviewEvent } from '../../shared/constants/reviews';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { applyEdit } from '../ai/agents/finding-editor.agent';
import { MAX_PATCHES } from '../ai/agents/patch-generator.agent';
import { ReviewStore } from '../ai/review-store.service';
import type { ApprovalDecision, FindingEdit, FindingState } from '../ai/state/investigation.types';
import { parsePatch } from '../ai/tools/diff-parser';
import { checkFinding } from '../ai/tools/finding-checks';
import { RepositoryReader } from '../ai/tools/repository-reader';
import { GithubApiError } from '../github/github-api.error';
import { GithubApiService, type RepositoryRef } from '../github/github-api.service';
import { ReviewPublisherService } from '../publishing/review-publisher.service';
import { ReviewQueueService } from '../reviews/review-queue.service';
import { ReviewsService } from '../reviews/reviews.service';
import type { ApproveDto, FindingEditDto, ReinvestigateDto, RejectDto, RequestPatchesDto } from './dto/approval-request.dto';
import {
  ApprovalRequestDto,
  ApprovalStateDto,
  PatchDto,
  personSelect,
  PublicationDto,
  PublishedReviewDto,
  ReviewPreviewDto,
} from './dto/approval-response.dto';
import { ReviewPermissionService } from './review-permission.service';

const MAX_REINVESTIGATIONS = 5;
const OUTDATED = 'This approval request is not open any more. Reload the review to see its current state.';

interface ReviewContext {
  id: string;
  status: ReviewRunStatus;
  commitSha: string;
  ref: RepositoryRef;
}

/** What people decide about a review. The paused workflow continues in the queue. */
@Injectable()
export class ApprovalsService {
  private readonly logger = new Logger(ApprovalsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly reviews: ReviewsService,
    private readonly store: ReviewStore,
    private readonly queue: ReviewQueueService,
    private readonly permissions: ReviewPermissionService,
    private readonly publisher: ReviewPublisherService,
    private readonly github: GithubApiService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async state(user: AuthenticatedUser, reviewId: string): Promise<ApprovalStateDto> {
    const { status, ref } = await this.visible(user, reviewId);
    const requests = await this.prisma.approvalRequest.findMany({
      where: { reviewRunId: reviewId },
      include: { requester: personSelect, decider: personSelect },
      orderBy: { revision: 'desc' },
    });
    const history = requests.map(ApprovalRequestDto.from);
    const open = status === ReviewRunStatus.AWAITING_APPROVAL;
    const reason = open ? await this.permissions.hint(user, ref) : 'This review does not wait for a decision.';
    return {
      reviewStatus: status,
      current: (open && history.find((request) => request.status === ApprovalStatus.PENDING)) || null,
      history,
      canDecide: reason === null,
      reason,
    };
  }

  async approve(user: AuthenticatedUser, reviewId: string, { approvalId, action, edits }: ApproveDto): Promise<ApprovalStateDto> {
    const review = await this.decidable(user, reviewId);
    if (action === 'EDIT') {
      const checked = await this.checkEdits(review, edits ?? []);
      return this.decide(user, reviewId, approvalId, { action, edits: checked, decidedAt: new Date().toISOString() });
    }
    if (edits) throw new BadRequestException('Edits need the action EDIT. The changed review can be approved afterwards.');
    const { comments, inSummary } = await this.publisher.preview(reviewId);
    if (comments.length + inSummary.length === 0) {
      throw new ConflictException('No finding has enough evidence to be published. Edit a finding to vouch for it, or reject the review.');
    }
    return this.decide(user, reviewId, approvalId, { action });
  }

  async reject(user: AuthenticatedUser, reviewId: string, { approvalId, note }: RejectDto): Promise<ApprovalStateDto> {
    await this.decidable(user, reviewId);
    return this.decide(user, reviewId, approvalId, { action: 'REJECT', note: note || null });
  }

  async reinvestigate(user: AuthenticatedUser, reviewId: string, { approvalId, note, findingIds }: ReinvestigateDto): Promise<ApprovalStateDto> {
    await this.decidable(user, reviewId);
    const earlier = await this.prisma.approvalRequest.count({
      where: { reviewRunId: reviewId, status: ApprovalStatus.REINVESTIGATION_REQUESTED },
    });
    if (earlier >= MAX_REINVESTIGATIONS) {
      throw new ConflictException(`This review was investigated again ${MAX_REINVESTIGATIONS} times already.`);
    }
    const findings = await this.acceptedFindings(reviewId, findingIds);
    return this.decide(user, reviewId, approvalId, { action: 'REINVESTIGATE', note, findingIds: findings.map(({ id }) => id) });
  }

  async requestPatches(user: AuthenticatedUser, reviewId: string, { approvalId, findingIds }: RequestPatchesDto): Promise<ApprovalStateDto> {
    await this.decidable(user, reviewId);
    const findings = await this.acceptedFindings(reviewId, findingIds);
    return this.decide(user, reviewId, approvalId, {
      action: 'GENERATE_PATCHES',
      findingIds: findings.slice(0, MAX_PATCHES).map(({ id }) => id),
    });
  }

  async patches(user: AuthenticatedUser, reviewId: string): Promise<PatchDto[]> {
    await this.visible(user, reviewId);
    const patches = await this.prisma.suggestedPatch.findMany({
      where: { reviewRunId: reviewId },
      include: { finding: { select: { title: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return patches.map(PatchDto.from);
  }

  /** An approved patch becomes part of the review as a suggestion. It never changes the branch. */
  async decidePatch(user: AuthenticatedUser, reviewId: string, patchId: string, status: 'APPROVED' | 'REJECTED'): Promise<PatchDto> {
    await this.decidable(user, reviewId);
    const patch = await this.prisma.suggestedPatch.findFirstOrThrow({ where: { id: patchId, reviewRunId: reviewId } });
    if (patch.status === PatchStatus.INVALID) throw new ConflictException('This patch does not apply to the reviewed commit.');
    const open = await this.prisma.approvalRequest.findFirst({ where: { reviewRunId: reviewId, status: ApprovalStatus.PENDING } });
    const decision = { decidedAt: new Date(), decidedBy: user.id };
    const done =
      open !== null &&
      (await this.store.whileAwaiting(reviewId, open.id, async (tx) => {
        const { count } = await tx.suggestedPatch.updateMany({
          where: { id: patchId, status: { in: [PatchStatus.PROPOSED, PatchStatus.APPROVED, PatchStatus.REJECTED], not: status } },
          data: { status, ...decision },
        });
        if (count === 0) throw new ConflictException(`This patch was already ${status.toLowerCase()}.`);
        if (status === PatchStatus.APPROVED) {
          // A finding can carry one fix.
          await tx.suggestedPatch.updateMany({
            where: { findingId: patch.findingId, id: { not: patchId }, status: PatchStatus.APPROVED },
            data: { status: PatchStatus.REJECTED, ...decision },
          });
        }
        return [{ action: ReviewEvent.PatchDecided, details: { patchId, status, filePath: patch.filePath } }];
      }));
    if (!done) throw new ConflictException(OUTDATED);
    this.logger.log(`User ${user.id} set patch ${patchId} of review ${reviewId} to ${status}`);
    const updated = await this.prisma.suggestedPatch.findUniqueOrThrow({ where: { id: patchId }, include: { finding: { select: { title: true } } } });
    return PatchDto.from(updated);
  }

  async publication(user: AuthenticatedUser, reviewId: string): Promise<PublicationDto> {
    const { status } = await this.visible(user, reviewId);
    const reviews = await this.prisma.publishedReview.findMany({
      where: { reviewRunId: reviewId },
      include: { publisher: personSelect },
      orderBy: { createdAt: 'desc' },
    });
    return {
      preview: status === ReviewRunStatus.AWAITING_APPROVAL ? ReviewPreviewDto.from(await this.publisher.preview(reviewId)) : null,
      reviews: reviews.map(PublishedReviewDto.from),
    };
  }

  private async decide(user: AuthenticatedUser, reviewId: string, approvalId: string, decision: ApprovalDecision): Promise<ApprovalStateDto> {
    if (!(await this.store.decide(reviewId, approvalId, decision, user.id))) throw new ConflictException(OUTDATED);
    this.logger.log(`User ${user.id} decided ${decision.action} for approval ${approvalId} of review ${reviewId}`);
    // If the queue is away, the regular recovery continues the review later.
    await this.queue.tryEnqueue(reviewId);
    return this.state(user, reviewId);
  }

  /** Answers 404 to people who cannot see the repository. */
  private async visible(user: AuthenticatedUser, reviewId: string): Promise<ReviewContext> {
    await this.reviews.get(user, reviewId);
    const { id, status, commitSha, pullRequest } = await this.prisma.reviewRun.findUniqueOrThrow({
      where: { id: reviewId },
      include: { pullRequest: { include: { repository: true } } },
    });
    const { installationId, fullName } = pullRequest.repository;
    return { id, status, commitSha, ref: { installationId: installationId ?? 0n, fullName } };
  }

  private async decidable(user: AuthenticatedUser, reviewId: string): Promise<ReviewContext> {
    const review = await this.visible(user, reviewId);
    if (review.status !== ReviewRunStatus.AWAITING_APPROVAL) throw new ConflictException(OUTDATED);
    if (!this.queue.enabled) throw new ServiceUnavailableException('Gemini is not configured on this server, so reviews cannot continue');
    const reason = await this.permissions.check(user, review.ref);
    if (reason) throw new ForbiddenException(reason);
    return review;
  }

  /** Most severe first. */
  private async acceptedFindings(reviewId: string, ids?: string[]): Promise<Finding[]> {
    const findings = await this.prisma.finding.findMany({
      where: { reviewRunId: reviewId, status: 'ACCEPTED', ...(ids ? { id: { in: ids } } : {}) },
      orderBy: [{ severity: 'asc' }, { confidence: 'desc' }],
    });
    if (ids && findings.length !== ids.length) throw new BadRequestException('One of the findings is not part of this review.');
    return findings;
  }

  /** An edited finding passes the same checks as one from the investigation. */
  private async checkEdits(review: ReviewContext, received: FindingEditDto[]): Promise<FindingEdit[]> {
    const edits = received.map(withoutNulls);
    const findings = await this.acceptedFindings(review.id, edits.map(({ findingId }) => findingId));
    const problems: { field: string; messages: string[] }[] = [];
    const files = new Set(findings.map(({ filePath }) => filePath));
    const reader = new RepositoryReader(this.github, review.ref, review.commitSha, this.config.investigation, files);
    const stored = await this.prisma.pullRequestFile.findMany({ where: { pullRequest: { reviewRuns: { some: { id: review.id } } } } });
    const hunks = stored.flatMap(({ filename, patch }) => parsePatch(filename, patch ?? ''));

    for (const [index, edit] of edits.entries()) {
      const field = `edits.${index}`;
      const { findingId, ...changes } = edit;
      if (Object.keys(changes).length === 0) {
        problems.push({ field, messages: ['Nothing is changed.'] });
        continue;
      }
      if (edit.exclude || (edit.lineNumber === undefined && edit.endLine === undefined)) continue;
      const { id, evidence, ...record } = findings.find((finding) => finding.id === findingId)!;
      const edited = applyEdit({ ...record, findingId: id, evidence } as unknown as FindingState, edit, '');
      const result = await checkFinding(edited, { read: (path) => reader.read(path), hunks, symbols: [] }).catch((error: unknown) => {
        if (error instanceof GithubApiError) throw new ServiceUnavailableException('GitHub did not answer, so the lines could not be checked. Try again.');
        throw error;
      });
      // Whether the finding belongs to the change was decided before, with more context than there is here.
      if (!result.ok && result.reason !== 'NOT_RELATED_TO_CHANGE') problems.push({ field, messages: [result.notes] });
      else if (result.ok && (result.finding.lineNumber !== edited.lineNumber || result.finding.endLine !== edited.endLine)) {
        const { lineNumber, endLine } = result.finding;
        problems.push({ field, messages: [`These lines are not where the evidence is. It is at lines ${lineNumber} to ${endLine}.`] });
      }
    }
    if (problems.length > 0) {
      throw new UnprocessableEntityException({ message: problems[0]!.messages[0], details: problems });
    }
    return edits;
  }
}

/** Null counts as left out, except where it removes the suggested fix. */
const withoutNulls = (edit: FindingEditDto): FindingEdit =>
  Object.fromEntries(
    Object.entries(edit).filter(([key, value]) => value !== undefined && (value !== null || key === 'suggestedFix')),
  ) as unknown as FindingEdit;
