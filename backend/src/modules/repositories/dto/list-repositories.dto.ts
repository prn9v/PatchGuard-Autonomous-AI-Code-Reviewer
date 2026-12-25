import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { QueryBoolean } from '../../../common/decorators/query-boolean.decorator';
import { Trim } from '../../../common/decorators/trim.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export const REPOSITORY_SORT_FIELDS = ['lastActivityAt', 'fullName', 'createdAt'] as const;

export class ListRepositoriesDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Matches part of owner/name', maxLength: 200 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @QueryBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ enum: REPOSITORY_SORT_FIELDS, default: 'lastActivityAt' })
  @IsOptional()
  @IsIn(REPOSITORY_SORT_FIELDS)
  sortBy: (typeof REPOSITORY_SORT_FIELDS)[number] = 'lastActivityAt';
}
