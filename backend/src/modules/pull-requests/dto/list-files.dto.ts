import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto, SORT_ORDERS, type SortOrder } from '../../../common/dto/pagination-query.dto';

export const FILE_SORT_FIELDS = ['filename', 'changes'] as const;

export class ListFilesDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: FILE_SORT_FIELDS, default: 'filename' })
  @IsOptional()
  @IsIn(FILE_SORT_FIELDS)
  sortBy: (typeof FILE_SORT_FIELDS)[number] = 'filename';

  @ApiPropertyOptional({ enum: SORT_ORDERS, default: 'asc' })
  @IsOptional()
  @IsIn(SORT_ORDERS)
  override sortOrder: SortOrder = 'asc';
}
