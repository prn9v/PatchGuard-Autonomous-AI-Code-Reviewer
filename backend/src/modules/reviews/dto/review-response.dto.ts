import { ApiProperty } from '@nestjs/swagger';
import { Prisma, ReviewRun, ReviewRunStatus } from '@prisma/client';

export const reviewInclude = {
  pullRequest: {
    select: {
      id: true,
      prNumber: true,
      title: true,
      repository: { select: { id: true, fullName: true } },
    },
  },
} satisfies Prisma.ReviewRunInclude;

type ReviewRecord = Prisma.ReviewRunGetPayload<{ include: typeof reviewInclude }>;

/** A review run on its own, as embedded in a pull request. */
export class ReviewSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ReviewRunStatus }) status!: ReviewRunStatus;
  @ApiProperty() commitSha!: string;
  @ApiProperty() totalFindings!: number;
  @ApiProperty({ type: String, nullable: true }) summary!: string | null;
  @ApiProperty({ type: String, nullable: true }) failureReason!: string | null;
  @ApiProperty({ type: Date, nullable: true }) startedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) completedAt!: Date | null;
  @ApiProperty() createdAt!: Date;

  static from(run: ReviewRun): ReviewSummaryDto {
    return {
      id: run.id,
      status: run.status,
      commitSha: run.commitSha,
      totalFindings: run.totalFindings,
      summary: run.summary,
      failureReason: run.failureReason,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      createdAt: run.createdAt,
    };
  }
}

export class ReviewPullRequestDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() prNumber!: number;
  @ApiProperty() title!: string;
  @ApiProperty({ format: 'uuid' }) repositoryId!: string;
  @ApiProperty() repositoryFullName!: string;
}

export class ReviewResponseDto extends ReviewSummaryDto {
  @ApiProperty({ type: ReviewPullRequestDto }) pullRequest!: ReviewPullRequestDto;

  static fromRecord(run: ReviewRecord): ReviewResponseDto {
    const { id, prNumber, title, repository } = run.pullRequest;
    return {
      ...ReviewSummaryDto.from(run),
      pullRequest: {
        id,
        prNumber,
        title,
        repositoryId: repository.id,
        repositoryFullName: repository.fullName,
      },
    };
  }
}
