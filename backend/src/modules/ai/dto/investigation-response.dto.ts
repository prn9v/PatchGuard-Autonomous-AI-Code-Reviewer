import { ApiProperty } from '@nestjs/swagger';
import {
  AgentExecutionLog,
  AgentExecutionStatus,
  FindingCategory,
  FindingSeverity,
  FindingStatus,
  InvestigationHistory,
  InvestigationPriority,
  InvestigationTask,
  InvestigationTaskStatus,
  Prisma,
  ReviewRunStatus,
  RiskCategory,
  VerificationResultStatus,
  VerificationStatus,
} from '@prisma/client';
import type { ReviewProgress } from '../graph/progress';
import type { EvidenceItem } from '../state/investigation.types';

export class EvidenceDto {
  @ApiProperty() filePath!: string;
  @ApiProperty() startLine!: number;
  @ApiProperty() endLine!: number;
  @ApiProperty() quote!: string;
  @ApiProperty({ enum: ['HEAD', 'REMOVED'] }) source!: 'HEAD' | 'REMOVED';
}

export const findingInclude = {
  verifications: { where: { kind: 'FINDING' }, orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.FindingInclude;
type FindingRecord = Prisma.FindingGetPayload<{ include: typeof findingInclude }>;

export class FindingVerificationDto {
  @ApiProperty({ enum: VerificationResultStatus }) status!: VerificationResultStatus;
  @ApiProperty() explanation!: string;
  @ApiProperty({ type: String, nullable: true, description: 'The test or rule behind the status' }) source!: string | null;
}

export class FindingResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: FindingCategory }) category!: FindingCategory;
  @ApiProperty({ enum: FindingSeverity }) severity!: FindingSeverity;
  @ApiProperty() filePath!: string;
  @ApiProperty() lineNumber!: number;
  @ApiProperty() endLine!: number;
  @ApiProperty() description!: string;
  @ApiProperty({ type: [EvidenceDto] }) evidence!: EvidenceDto[];
  @ApiProperty() impact!: string;
  @ApiProperty({ type: String, nullable: true }) suggestedFix!: string | null;
  @ApiProperty({ minimum: 0, maximum: 1 }) confidence!: number;
  @ApiProperty({ type: [String] }) relatedSymbols!: string[];
  @ApiProperty({ enum: VerificationStatus }) verificationStatus!: VerificationStatus;
  @ApiProperty({ enum: FindingStatus }) status!: FindingStatus;
  @ApiProperty({ type: String, nullable: true }) rejectionReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) criticNotes!: string | null;
  @ApiProperty({ type: Date, nullable: true, description: 'When a person last changed the text' }) editedAt!: Date | null;
  @ApiProperty({ type: FindingVerificationDto, nullable: true, description: 'What running the code showed' })
  verification!: FindingVerificationDto | null;
  @ApiProperty() createdAt!: Date;

  static from({ reviewRunId: _run, taskId: _task, evidence, verifications, ...finding }: FindingRecord): FindingResponseDto {
    const [latest] = verifications;
    return {
      ...finding,
      evidence: evidence as unknown as EvidenceItem[],
      verification: latest ? { status: latest.status, explanation: latest.output ?? '', source: latest.testName || null } : null,
    };
  }
}

export class InvestigationTaskDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() taskDescription!: string;
  @ApiProperty() reason!: string;
  @ApiProperty() filePath!: string;
  @ApiProperty({ type: String, nullable: true }) symbol!: string | null;
  @ApiProperty({ enum: RiskCategory }) riskCategory!: RiskCategory;
  @ApiProperty({ enum: InvestigationPriority }) priority!: InvestigationPriority;
  @ApiProperty({ enum: InvestigationTaskStatus }) status!: InvestigationTaskStatus;
  @ApiProperty() iteration!: number;
  @ApiProperty() createdAt!: Date;

  static from({ reviewRunId: _run, ...task }: InvestigationTask): InvestigationTaskDto {
    return task;
  }
}

export class HistoryEntryDto {
  @ApiProperty({ description: 'Position in the live stream' }) sequence!: number;
  @ApiProperty() action!: string;
  @ApiProperty({ type: Object }) details!: unknown;
  @ApiProperty() createdAt!: Date;

  static from({ sequence, action, details, createdAt }: InvestigationHistory): HistoryEntryDto {
    return { sequence, action, details, createdAt };
  }
}

export class TokenUsageDto {
  @ApiProperty() inputTokens!: number;
  @ApiProperty() outputTokens!: number;
  @ApiProperty() totalTokens!: number;
}

export class FindingCountsDto {
  @ApiProperty() candidates!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() rejected!: number;
}

export class InvestigationResponseDto {
  @ApiProperty({ format: 'uuid' }) reviewId!: string;
  @ApiProperty({ enum: ReviewRunStatus }) status!: ReviewRunStatus;
  @ApiProperty({ type: Object, nullable: true, description: 'Stage, iteration, changed files, risks and explored files. Null until the first step is done.' })
  progress!: ReviewProgress | null;
  @ApiProperty() maxIterations!: number;
  @ApiProperty({ type: [InvestigationTaskDto] }) tasks!: InvestigationTaskDto[];
  @ApiProperty({ type: [HistoryEntryDto], description: 'The latest events, oldest first' }) history!: HistoryEntryDto[];
  @ApiProperty({ type: FindingCountsDto }) findings!: FindingCountsDto;
  @ApiProperty({ type: TokenUsageDto }) tokenUsage!: TokenUsageDto;
}

export class AgentLogDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() agentName!: string;
  @ApiProperty() inputSummary!: string;
  @ApiProperty() outputSummary!: string;
  @ApiProperty({ description: 'Milliseconds' }) executionTime!: number;
  @ApiProperty() inputTokens!: number;
  @ApiProperty() outputTokens!: number;
  @ApiProperty({ type: String, nullable: true }) model!: string | null;
  @ApiProperty({ enum: AgentExecutionStatus }) status!: AgentExecutionStatus;
  @ApiProperty() createdAt!: Date;

  static from({ reviewRunId: _run, ...log }: AgentExecutionLog): AgentLogDto {
    return log;
  }
}
