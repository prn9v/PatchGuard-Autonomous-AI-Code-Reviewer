import { ApiPropertyOptional } from '@nestjs/swagger';
import { EvaluationEngine, ReviewRunStatus } from '@prisma/client';
import { IsEnum, IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class AnalyticsQueryDto {
  @ApiPropertyOptional({ format: 'date-time', description: 'Start of the period. 30 days before the end when left out.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ format: 'date-time', description: 'End of the period, not included. Now when left out. A date without a time means its first moment (UTC).' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  repositoryId?: string;
}

export class AccuracyQueryDto extends AnalyticsQueryDto {
  @ApiPropertyOptional({ enum: EvaluationEngine, default: EvaluationEngine.GEMINI })
  @IsOptional()
  @IsEnum(EvaluationEngine)
  engine: EvaluationEngine = EvaluationEngine.GEMINI;
}

export class ReviewHistoryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  repositoryId?: string;

  @ApiPropertyOptional({ enum: ReviewRunStatus })
  @IsOptional()
  @IsEnum(ReviewRunStatus)
  status?: ReviewRunStatus;
}
