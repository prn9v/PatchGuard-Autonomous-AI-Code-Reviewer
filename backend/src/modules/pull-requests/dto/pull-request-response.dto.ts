import { ApiProperty } from '@nestjs/swagger';
import {
  Prisma,
  PullRequestCommit,
  PullRequestFile,
  PullRequestStatus,
  ReviewRunStatus,
} from '@prisma/client';
import { ReviewSummaryDto } from '../../reviews/dto/review-response.dto';

export const pullRequestInclude = {
  repository: { select: { id: true, fullName: true } },
  currentReviewRun: { select: { status: true } },
} satisfies Prisma.PullRequestInclude;

export const pullRequestDetailInclude = {
  ...pullRequestInclude,
  commits: { orderBy: { position: 'asc' } },
  reviewRuns: { orderBy: { createdAt: 'desc' }, take: 20 },
} satisfies Prisma.PullRequestInclude;

type PullRequestRecord = Prisma.PullRequestGetPayload<{ include: typeof pullRequestInclude }>;
type PullRequestDetailRecord = Prisma.PullRequestGetPayload<{
  include: typeof pullRequestDetailInclude;
}>;

export class PullRequestRepositoryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() fullName!: string;
}

export class PullRequestResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() prNumber!: number;
  @ApiProperty() title!: string;
  @ApiProperty() author!: string;
  @ApiProperty({ type: String, nullable: true }) authorAvatarUrl!: string | null;
  @ApiProperty() htmlUrl!: string;
  @ApiProperty() sourceBranch!: string;
  @ApiProperty() targetBranch!: string;
  @ApiProperty({ enum: PullRequestStatus }) status!: PullRequestStatus;
  @ApiProperty({
    enum: ReviewRunStatus,
    nullable: true,
    description: 'Null when no review was requested, for example a PR first seen when it closed',
  })
  reviewStatus!: ReviewRunStatus | null;
  @ApiProperty({ type: PullRequestRepositoryDto }) repository!: PullRequestRepositoryDto;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;

  static from(pullRequest: PullRequestRecord): PullRequestResponseDto {
    return {
      id: pullRequest.id,
      prNumber: pullRequest.prNumber,
      title: pullRequest.title,
      author: pullRequest.author,
      authorAvatarUrl: pullRequest.authorAvatarUrl,
      htmlUrl: pullRequest.htmlUrl,
      sourceBranch: pullRequest.sourceBranch,
      targetBranch: pullRequest.targetBranch,
      status: pullRequest.status,
      reviewStatus: pullRequest.currentReviewRun?.status ?? null,
      repository: pullRequest.repository,
      createdAt: pullRequest.githubCreatedAt,
      updatedAt: pullRequest.githubUpdatedAt,
    };
  }
}

export class PullRequestCommitDto {
  @ApiProperty() sha!: string;
  @ApiProperty() message!: string;
  @ApiProperty() authorName!: string;
  @ApiProperty({ type: Date, nullable: true }) committedAt!: Date | null;

  static from({ sha, message, authorName, committedAt }: PullRequestCommit): PullRequestCommitDto {
    return { sha, message, authorName, committedAt };
  }
}

export class PullRequestDetailDto extends PullRequestResponseDto {
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty() commitSha!: string;
  @ApiProperty() baseCommitSha!: string;
  @ApiProperty() additions!: number;
  @ApiProperty() deletions!: number;
  @ApiProperty() changedFiles!: number;
  @ApiProperty() commitCount!: number;
  @ApiProperty({ type: [PullRequestCommitDto] }) commits!: PullRequestCommitDto[];
  @ApiProperty({ type: [ReviewSummaryDto], description: 'Newest first, at most 20' })
  reviews!: ReviewSummaryDto[];

  static fromDetail(pullRequest: PullRequestDetailRecord): PullRequestDetailDto {
    return {
      ...PullRequestResponseDto.from(pullRequest),
      description: pullRequest.description,
      commitSha: pullRequest.commitSha,
      baseCommitSha: pullRequest.baseCommitSha,
      additions: pullRequest.additions,
      deletions: pullRequest.deletions,
      changedFiles: pullRequest.changedFiles,
      commitCount: pullRequest.commitCount,
      commits: pullRequest.commits.map(PullRequestCommitDto.from),
      reviews: pullRequest.reviewRuns.map(ReviewSummaryDto.from),
    };
  }
}

export class PullRequestFileDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() filename!: string;
  @ApiProperty({ type: String, nullable: true }) previousFilename!: string | null;
  @ApiProperty({ example: 'modified' }) status!: string;
  @ApiProperty() additions!: number;
  @ApiProperty() deletions!: number;
  @ApiProperty() changes!: number;
  @ApiProperty({ type: String, nullable: true, description: 'Null for binary or very large files' })
  patch!: string | null;

  static from(file: PullRequestFile): PullRequestFileDto {
    return {
      id: file.id,
      filename: file.filename,
      previousFilename: file.previousFilename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      changes: file.changes,
      patch: file.patch,
    };
  }
}
