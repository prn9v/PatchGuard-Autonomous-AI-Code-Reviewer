import { ApiPropertyOptional } from '@nestjs/swagger';
import { PullRequestStatus, ReviewRunStatus } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { Trim } from '../../../common/decorators/trim.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export const PULL_REQUEST_SORT_FIELDS = ['updatedAt', 'createdAt', 'prNumber', 'title'] as const;

export class ListPullRequestsDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Matches the title, author, branch or repository, or the PR number',
    maxLength: 200,
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  repositoryId?: string;

  @ApiPropertyOptional({ enum: PullRequestStatus })
  @IsOptional()
  @IsEnum(PullRequestStatus)
  status?: PullRequestStatus;

  @ApiPropertyOptional({ enum: ReviewRunStatus, description: 'Status of the head commit review' })
  @IsOptional()
  @IsEnum(ReviewRunStatus)
  reviewStatus?: ReviewRunStatus;

  @ApiPropertyOptional({
    enum: PULL_REQUEST_SORT_FIELDS,
    default: 'updatedAt',
    description: 'Dates are the ones GitHub reports',
  })
  @IsOptional()
  @IsIn(PULL_REQUEST_SORT_FIELDS)
  sortBy: (typeof PULL_REQUEST_SORT_FIELDS)[number] = 'updatedAt';
}
