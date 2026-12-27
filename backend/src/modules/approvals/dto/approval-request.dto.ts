import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FindingSeverity } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MAX_PATCHES } from '../../ai/agents/patch-generator.agent';

const Trim = () => Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));

/** The person decides about the request they saw. If it was answered or replaced meanwhile, the API answers 409. */
export class DecisionDto {
  @ApiProperty({ format: 'uuid', description: 'The open approval request, from GET approval' })
  @IsUUID()
  approvalId!: string;
}

/** A field that is left out keeps its value. The same lengths apply as to findings of the investigation. */
export class FindingEditDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  findingId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @Length(8, 200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @Length(40, 4_000)
  description?: string;

  @ApiPropertyOptional({ enum: FindingSeverity })
  @IsOptional()
  @IsEnum(FindingSeverity)
  severity?: FindingSeverity;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @Length(10, 2_000)
  impact?: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Null removes it' })
  @IsOptional()
  @Trim()
  @IsString()
  @Length(1, 4_000)
  suggestedFix?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  lineNumber?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  endLine?: number;

  @ApiPropertyOptional({ description: 'Leaves the finding out of the review' })
  @IsOptional()
  @IsBoolean()
  exclude?: boolean;
}

export class ApproveDto extends DecisionDto {
  @ApiProperty({ enum: ['APPROVE', 'EDIT'], description: 'EDIT stores the changes and asks for approval again' })
  @IsIn(['APPROVE', 'EDIT'])
  action!: 'APPROVE' | 'EDIT';

  @ApiPropertyOptional({ type: [FindingEditDto], description: 'Only for EDIT' })
  @ValidateIf(({ action, edits }: ApproveDto) => action === 'EDIT' || edits !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique(({ findingId }: FindingEditDto) => findingId)
  @ValidateNested({ each: true })
  @Type(() => FindingEditDto)
  edits?: FindingEditDto[];
}

export class RejectDto extends DecisionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1_000)
  note?: string;
}

export class ReinvestigateDto extends DecisionDto {
  @ApiProperty({ description: 'What to look at. The investigation gets it as a hint.' })
  @Trim()
  @IsString()
  @Length(5, 1_000)
  note!: string;

  @ApiPropertyOptional({ type: [String], description: 'All findings when left out' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  findingIds?: string[];
}

export class RequestPatchesDto extends DecisionDto {
  @ApiPropertyOptional({ type: [String], description: `At most ${MAX_PATCHES}. The most severe findings when left out.` })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_PATCHES)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  findingIds?: string[];
}
