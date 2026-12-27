import { ApiProperty } from '@nestjs/swagger';
import { EvaluationEngine, FindingCategory, ReviewRunStatus } from '@prisma/client';
import { AccuracyDto, CategoryMetricsDto } from '../../evaluation/dto/evaluation-response.dto';

const nullableNumber = { type: Number, nullable: true } as const;
const milliseconds = { type: Number, nullable: true, description: 'Milliseconds. Null when nothing was measured.' } as const;
const dollars = { type: Number, nullable: true, description: 'US dollars at list price. Null when the price of a used model is unknown.' } as const;
const day = { example: '2026-12-27', description: 'A day in UTC' } as const;

export class PeriodDto {
  @ApiProperty() from!: Date;
  @ApiProperty() to!: Date;
}

export class BenchmarkSummaryDto extends AccuracyDto {
  @ApiProperty({ format: 'uuid' }) evaluationId!: string;
  @ApiProperty({ enum: EvaluationEngine }) engine!: EvaluationEngine;
  @ApiProperty({ type: String, nullable: true }) model!: string | null;
  @ApiProperty() datasetVersion!: string;
  @ApiProperty() totalFixtures!: number;
  @ApiProperty(nullableNumber) falsePositiveRate!: number | null;
  @ApiProperty() completedAt!: Date;
}

export class OverviewDto {
  @ApiProperty({ type: PeriodDto }) period!: PeriodDto;
  @ApiProperty({ description: 'Pull requests with a finished investigation' }) pullRequestsReviewed!: number;
  @ApiProperty() reviewsFinished!: number;
  @ApiProperty() reviewsFailed!: number;
  @ApiProperty({ description: 'Findings that the critic and people accepted' }) findings!: number;
  @ApiProperty({ description: 'Critical findings in a security category' }) criticalVulnerabilities!: number;
  @ApiProperty({ description: 'Findings that a test in the sandbox confirmed' }) verifiedFindings!: number;
  @ApiProperty(milliseconds) averageReviewTime!: number | null;
  @ApiProperty() totalTokens!: number;
  @ApiProperty(dollars) estimatedCost!: number | null;
  @ApiProperty(nullableNumber) agentFailureRate!: number | null;
  @ApiProperty(nullableNumber) testExecutionSuccessRate!: number | null;
  @ApiProperty({ type: BenchmarkSummaryDto, nullable: true, description: 'The last complete benchmark with Gemini, of any time. Null when none was run.' })
  benchmark!: BenchmarkSummaryDto | null;
}

export class AccuracyAnalyticsDto {
  @ApiProperty({ type: PeriodDto }) period!: PeriodDto;
  @ApiProperty({ enum: EvaluationEngine }) engine!: EvaluationEngine;
  @ApiProperty({ type: BenchmarkSummaryDto, nullable: true, description: 'The last complete run, also when it is older than the period' })
  latest!: BenchmarkSummaryDto | null;
  @ApiProperty({ type: [BenchmarkSummaryDto], description: 'Complete runs of the whole benchmark, oldest first' }) history!: BenchmarkSummaryDto[];
  @ApiProperty({ type: [CategoryMetricsDto], description: 'Of the latest run' }) categories!: CategoryMetricsDto[];
}

export class RejectionReasonDto {
  @ApiProperty() reason!: string;
  @ApiProperty() count!: number;
}

export class CategoryRejectionsDto {
  @ApiProperty({ enum: FindingCategory }) category!: FindingCategory;
  @ApiProperty() accepted!: number;
  @ApiProperty() rejected!: number;
}

export class FalsePositivesDto {
  @ApiProperty({ type: PeriodDto }) period!: PeriodDto;
  @ApiProperty({ type: BenchmarkSummaryDto, nullable: true }) benchmark!: BenchmarkSummaryDto | null;
  @ApiProperty() accepted!: number;
  @ApiProperty({ description: 'Rejected by the critic before anyone saw them' }) rejectedByCritic!: number;
  @ApiProperty({ description: 'Shown to a person, who then removed them' }) rejectedByPeople!: number;
  @ApiProperty({ ...nullableNumber, description: 'Removed by people / shown to people. An indication from real use, not the false positive rate of the benchmark.' })
  dismissalRate!: number | null;
  @ApiProperty() reviewsRejected!: number;
  @ApiProperty({ type: [RejectionReasonDto] }) reasons!: RejectionReasonDto[];
  @ApiProperty({ type: [CategoryRejectionsDto] }) categories!: CategoryRejectionsDto[];
}

export class DailyLatencyDto {
  @ApiProperty(day) day!: string;
  @ApiProperty() reviews!: number;
  @ApiProperty(milliseconds) average!: number | null;
  @ApiProperty(milliseconds) p50!: number | null;
  @ApiProperty(milliseconds) p95!: number | null;
}

export class AgentLatencyDto {
  @ApiProperty() agentName!: string;
  @ApiProperty() steps!: number;
  @ApiProperty() failures!: number;
  @ApiProperty() average!: number;
  @ApiProperty() p95!: number;
}

export class SandboxLatencyDto {
  @ApiProperty({ description: 'Runs that were started' }) runs!: number;
  @ApiProperty(milliseconds) average!: number | null;
  @ApiProperty(milliseconds) p95!: number | null;
  @ApiProperty({ description: 'Milliseconds' }) total!: number;
  @ApiProperty({ ...nullableNumber, description: 'Runs whose tests could be executed / started runs. Failing tests are a result, not a failure.' })
  successRate!: number | null;
}

export class LatencyDto {
  @ApiProperty({ type: PeriodDto }) period!: PeriodDto;
  @ApiProperty() reviews!: number;
  @ApiProperty(milliseconds) average!: number | null;
  @ApiProperty(milliseconds) p50!: number | null;
  @ApiProperty(milliseconds) p95!: number | null;
  @ApiProperty(nullableNumber) agentFailureRate!: number | null;
  @ApiProperty({ type: [DailyLatencyDto] }) days!: DailyLatencyDto[];
  @ApiProperty({ type: [AgentLatencyDto] }) agents!: AgentLatencyDto[];
  @ApiProperty({ type: SandboxLatencyDto }) sandbox!: SandboxLatencyDto;
}

export class UsageDto {
  @ApiProperty() requests!: number;
  @ApiProperty() inputTokens!: number;
  @ApiProperty() outputTokens!: number;
  @ApiProperty(dollars) estimatedCost!: number | null;
}

export class DailyUsageDto extends UsageDto {
  @ApiProperty(day) day!: string;
}

export class NamedUsageDto extends UsageDto {
  @ApiProperty() name!: string;
}

export class TokenUsageDto extends UsageDto {
  @ApiProperty({ type: PeriodDto }) period!: PeriodDto;
  @ApiProperty() reviews!: number;
  @ApiProperty({ ...nullableNumber, description: 'For each review' }) averageInputTokens!: number | null;
  @ApiProperty({ ...nullableNumber, description: 'For each review' }) averageOutputTokens!: number | null;
  @ApiProperty(dollars) averageCost!: number | null;
  @ApiProperty({ type: [DailyUsageDto] }) days!: DailyUsageDto[];
  @ApiProperty({ type: [NamedUsageDto] }) agents!: NamedUsageDto[];
  @ApiProperty({ type: [NamedUsageDto] }) models!: NamedUsageDto[];
  @ApiProperty({ type: UsageDto, description: 'Used by benchmark runs, which are not part of the other numbers' }) evaluations!: UsageDto;
}

export class ReviewHistoryItemDto {
  @ApiProperty({ format: 'uuid' }) reviewId!: string;
  @ApiProperty({ enum: ReviewRunStatus }) status!: ReviewRunStatus;
  @ApiProperty({ format: 'uuid' }) pullRequestId!: string;
  @ApiProperty() prNumber!: number;
  @ApiProperty() title!: string;
  @ApiProperty() repositoryFullName!: string;
  @ApiProperty() startedAt!: Date;
  @ApiProperty(milliseconds) duration!: number | null;
  @ApiProperty() findings!: number;
  @ApiProperty() criticalFindings!: number;
  @ApiProperty() verifiedFindings!: number;
  @ApiProperty() tokens!: number;
  @ApiProperty(dollars) estimatedCost!: number | null;
  @ApiProperty(milliseconds) sandboxTime!: number | null;
}

export class QueueMetricsDto {
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'Workers that are connected to the queue' }) workers!: number;
  @ApiProperty() waiting!: number;
  @ApiProperty() active!: number;
  @ApiProperty() delayed!: number;
  @ApiProperty() failed!: number;
}

export class MetricPointDto {
  @ApiProperty() at!: Date;
  @ApiProperty() value!: number;
}

export class MetricSeriesDto {
  @ApiProperty() name!: string;
  @ApiProperty({ type: [MetricPointDto] }) points!: MetricPointDto[];
}

export class SystemDto {
  @ApiProperty({ type: [QueueMetricsDto] }) queues!: QueueMetricsDto[];
  @ApiProperty({ type: [MetricSeriesDto], description: 'Averages of each hour of the last day' }) history!: MetricSeriesDto[];
}
