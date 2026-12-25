import { ApiProperty } from '@nestjs/swagger';
import type { PaginationQueryDto } from './pagination-query.dto';

export class PaginationMetaDto {
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

/** Returned by list services. The response interceptor turns it into `{ data, meta }`. */
export class Paginated<T> {
  readonly meta: PaginationMetaDto;

  constructor(
    readonly items: T[],
    total: number,
    { page, pageSize }: Pick<PaginationQueryDto, 'page' | 'pageSize'>,
  ) {
    this.meta = { page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
  }
}
