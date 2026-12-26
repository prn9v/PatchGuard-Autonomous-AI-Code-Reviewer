import { ApiProperty } from '@nestjs/swagger';
import { ApprovalRequest, ApprovalStatus, PatchStatus, PublicationStatus, PublishedReview, ReviewRunStatus, SuggestedPatch } from '@prisma/client';
import type { ApprovalDecision } from '../../ai/state/investigation.types';
import type { ComposedComment, ComposedReview } from '../../publishing/review-composer';

export class PersonDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
}

export const personSelect = { select: { id: true, name: true } } as const;
type WithPeople = ApprovalRequest & { requester: PersonDto | null; decider: PersonDto | null };

export class ApprovalRequestDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ enum: ApprovalStatus }) status!: ApprovalStatus;
  @ApiProperty({ type: PersonDto, nullable: true, description: 'Null when the review itself asks' }) requestedBy!: PersonDto | null;
  @ApiProperty({ type: PersonDto, nullable: true }) decidedBy!: PersonDto | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() expiresAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) decidedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) approvedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) rejectedAt!: Date | null;

  static from(request: WithPeople): ApprovalRequestDto {
    const { id, revision, status, requester, decider, createdAt, expiresAt, decidedAt, approvedAt, rejectedAt } = request;
    const decision = request.decision as unknown as ApprovalDecision | null;
    const note = decision && 'note' in decision ? decision.note : null;
    return { id, revision, status, requestedBy: requester, decidedBy: decider, note, createdAt, expiresAt, decidedAt, approvedAt, rejectedAt };
  }
}

export class ApprovalStateDto {
  @ApiProperty({ enum: ReviewRunStatus }) reviewStatus!: ReviewRunStatus;
  @ApiProperty({ type: ApprovalRequestDto, nullable: true, description: 'The open request' }) current!: ApprovalRequestDto | null;
  @ApiProperty({ type: [ApprovalRequestDto], description: 'All requests, latest first' }) history!: ApprovalRequestDto[];
  @ApiProperty() canDecide!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'Why this person cannot decide' }) reason!: string | null;
}

export class PatchDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) findingId!: string;
  @ApiProperty() findingTitle!: string;
  @ApiProperty({ enum: PatchStatus }) status!: PatchStatus;
  @ApiProperty() filePath!: string;
  @ApiProperty() startLine!: number;
  @ApiProperty() endLine!: number;
  @ApiProperty() originalCode!: string;
  @ApiProperty() suggestedCode!: string;
  @ApiProperty() unifiedDiff!: string;
  @ApiProperty() explanation!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Why it is INVALID' }) failureReason!: string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) decidedAt!: Date | null;

  static from({ reviewRunId: _run, decidedBy: _by, finding, ...patch }: SuggestedPatch & { finding: { title: string } }): PatchDto {
    return { ...patch, findingTitle: finding.title };
  }
}

export class InlineCommentDto {
  @ApiProperty({ format: 'uuid' }) findingId!: string;
  @ApiProperty() path!: string;
  @ApiProperty() line!: number;
  @ApiProperty({ type: Number, nullable: true }) startLine!: number | null;
  @ApiProperty() body!: string;

  static from({ findingId, path, line, start_line, body }: ComposedComment): InlineCommentDto {
    return { findingId, path, line, startLine: start_line ?? null, body };
  }
}

export class WithheldFindingDto {
  @ApiProperty({ format: 'uuid' }) findingId!: string;
  @ApiProperty() reason!: string;
}

export class ReviewPreviewDto {
  @ApiProperty({ description: 'Markdown' }) body!: string;
  @ApiProperty({ type: [InlineCommentDto] }) comments!: InlineCommentDto[];
  @ApiProperty({ type: [String], description: 'Findings described in the summary, because their lines are not in the diff' }) inSummary!: string[];
  @ApiProperty({ type: [WithheldFindingDto] }) withheld!: WithheldFindingDto[];

  static from({ comments, ...review }: ComposedReview): ReviewPreviewDto {
    return { ...review, comments: comments.map(InlineCommentDto.from) };
  }
}

export class PublishedReviewDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, nullable: true }) githubReviewId!: string | null;
  @ApiProperty({ enum: PublicationStatus }) reviewStatus!: PublicationStatus;
  @ApiProperty({ type: String, nullable: true }) htmlUrl!: string | null;
  @ApiProperty({ description: 'Markdown' }) body!: string;
  @ApiProperty({ type: [InlineCommentDto] }) comments!: InlineCommentDto[];
  @ApiProperty({ type: String, nullable: true }) failureReason!: string | null;
  @ApiProperty({ type: PersonDto, nullable: true }) publishedBy!: PersonDto | null;
  @ApiProperty({ type: Date, nullable: true }) publishedAt!: Date | null;
  @ApiProperty() createdAt!: Date;

  static from(review: PublishedReview & { publisher: PersonDto | null }): PublishedReviewDto {
    const { id, githubReviewId, reviewStatus, htmlUrl, body, comments, failureReason, publisher, publishedAt, createdAt } = review;
    return {
      id,
      githubReviewId: githubReviewId?.toString() ?? null,
      reviewStatus,
      htmlUrl,
      // Without the marker that identifies the review on GitHub.
      body: body.replace(/\s*<!--[^>]*-->\s*$/, ''),
      comments: (comments as unknown as ComposedComment[]).map(InlineCommentDto.from),
      failureReason,
      publishedBy: publisher,
      publishedAt,
      createdAt,
    };
  }
}

export class PublicationDto {
  @ApiProperty({ type: ReviewPreviewDto, nullable: true, description: 'Only while the review waits for approval' }) preview!: ReviewPreviewDto | null;
  @ApiProperty({ type: [PublishedReviewDto], description: 'Latest first' }) reviews!: PublishedReviewDto[];
}
