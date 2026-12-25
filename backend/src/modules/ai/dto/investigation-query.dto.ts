import { ApiPropertyOptional } from '@nestjs/swagger';
import { FindingCategory, FindingSeverity, FindingStatus } from '@prisma/client';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ListFindingsDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: FindingStatus, default: FindingStatus.ACCEPTED })
  @IsOptional()
  @IsEnum(FindingStatus)
  status: FindingStatus = FindingStatus.ACCEPTED;

  @ApiPropertyOptional({ enum: FindingSeverity })
  @IsOptional()
  @IsEnum(FindingSeverity)
  severity?: FindingSeverity;

  @ApiPropertyOptional({ enum: FindingCategory })
  @IsOptional()
  @IsEnum(FindingCategory)
  category?: FindingCategory;
}

export class StartReviewDto {
  @ApiPropertyOptional({
    default: false,
    description: 'Discard the results of a finished review and investigate again from the beginning',
  })
  @IsOptional()
  @IsBoolean()
  restart: boolean = false;
}
