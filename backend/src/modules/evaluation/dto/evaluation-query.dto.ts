import { ApiPropertyOptional } from '@nestjs/swagger';
import { BugGroup, EvaluationEngine, EvaluationStatus } from '@prisma/client';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { QueryBoolean } from '../../../common/decorators/query-boolean.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class RunEvaluationDto {
  @ApiPropertyOptional({
    enum: EvaluationEngine,
    default: EvaluationEngine.GEMINI,
    description: 'GEMINI runs the agents that review pull requests. STATIC_RULES is a free baseline without a model.',
  })
  @IsOptional()
  @IsEnum(EvaluationEngine)
  engine: EvaluationEngine = EvaluationEngine.GEMINI;

  @ApiPropertyOptional({ enum: BugGroup, isArray: true, description: 'Only these groups, for example to save quota. Everything when left out.' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(Object.keys(BugGroup).length)
  @IsEnum(BugGroup, { each: true })
  groups: BugGroup[] = [];

  @ApiPropertyOptional({
    default: false,
    description: 'Let Gemini decide about findings that the rules could not match with certainty. It is tested on labelled examples first.',
  })
  @IsOptional()
  @IsBoolean()
  useJudge: boolean = false;
}

export class ListEvaluationsDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: EvaluationStatus })
  @IsOptional()
  @IsEnum(EvaluationStatus)
  status?: EvaluationStatus;

  @ApiPropertyOptional({ enum: EvaluationEngine })
  @IsOptional()
  @IsEnum(EvaluationEngine)
  engine?: EvaluationEngine;
}

export class ListEvaluationResultsDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: BugGroup })
  @IsOptional()
  @IsEnum(BugGroup)
  group?: BugGroup;

  @ApiPropertyOptional({ description: 'Only fixtures that passed, or only those that did not' })
  @IsOptional()
  @QueryBoolean()
  passed?: boolean;
}
