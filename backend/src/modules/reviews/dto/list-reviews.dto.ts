import { ApiPropertyOptional } from '@nestjs/swagger';
import { ReviewRunStatus } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export const REVIEW_SORT_FIELDS = ['createdAt', 'completedAt'] as const;

export class ListReviewsDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ReviewRunStatus })
  @IsOptional()
  @IsEnum(ReviewRunStatus)
  status?: ReviewRunStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  pullRequestId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  repositoryId?: string;

  @ApiPropertyOptional({ enum: REVIEW_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(REVIEW_SORT_FIELDS)
  sortBy: (typeof REVIEW_SORT_FIELDS)[number] = 'createdAt';
}
