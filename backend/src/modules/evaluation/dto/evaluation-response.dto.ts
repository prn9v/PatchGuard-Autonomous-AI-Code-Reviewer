import { ApiProperty } from '@nestjs/swagger';
import {
  BugGroup,
  EvaluationEngine,
  EvaluationResult,
  EvaluationResultStatus,
  EvaluationRun,
  EvaluationStatus,
  FindingCategory,
  FindingSeverity,
} from '@prisma/client';
import type { Benchmark } from '../benchmark/fixture';
import type { MatchedFinding, MatchOutcome, MatchScore } from '../scoring/matcher';
import type { Accuracy, CategoryMetrics, EvaluationMetrics } from '../scoring/metrics';

const nullableNumber = { type: Number, nullable: true } as const;

export class AccuracyDto implements Accuracy {
  @ApiProperty({ ...nullableNumber, description: 'TP / (TP + FP), from 0 to 1. Null when nothing was reported.' }) precision!: number | null;
  @ApiProperty({ ...nullableNumber, description: 'TP / (TP + FN), from 0 to 1. Null when there was nothing to find.' }) recall!: number | null;
  @ApiProperty(nullableNumber) f1Score!: number | null;
}

export class EvaluationRunDto extends AccuracyDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() benchmarkName!: string;
  @ApiProperty({ description: 'Runs with different versions are not comparable' }) datasetVersion!: string;
  @ApiProperty({ enum: EvaluationEngine }) engine!: EvaluationEngine;
  @ApiProperty({ type: String, nullable: true }) model!: string | null;
  @ApiProperty({ enum: BugGroup, isArray: true, description: 'Empty for the whole benchmark' }) groups!: BugGroup[];
  @ApiProperty() judgeEnabled!: boolean;
  @ApiProperty(nullableNumber) judgeAccuracy!: number | null;
  @ApiProperty({ enum: EvaluationStatus }) status!: EvaluationStatus;
  @ApiProperty({ type: String, nullable: true }) failureReason!: string | null;
  @ApiProperty() totalFixtures!: number;
  @ApiProperty() completedFixtures!: number;
  @ApiProperty() passedFixtures!: number;
  @ApiProperty({ ...nullableNumber, description: 'Clean pull requests with a finding / all clean pull requests' }) falsePositiveRate!: number | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) startedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) completedAt!: Date | null;

  static from({ requestedById: _requestedById, ...run }: EvaluationRun, passedFixtures: number): EvaluationRunDto {
    return { ...run, passedFixtures };
  }
}

export class CategoryMetricsDto extends AccuracyDto implements CategoryMetrics {
  @ApiProperty({ enum: BugGroup }) group!: BugGroup;
  @ApiProperty({ type: String, nullable: true }) bugCategory!: string | null;
  @ApiProperty() fixtures!: number;
  @ApiProperty() passed!: number;
  @ApiProperty() truePositives!: number;
  @ApiProperty() falsePositives!: number;
  @ApiProperty() falseNegatives!: number;
}

/** Computed from the stored results, also while the evaluation still runs. */
export class EvaluationMetricsDto extends AccuracyDto implements EvaluationMetrics {
  @ApiProperty() measuredFixtures!: number;
  @ApiProperty() failedFixtures!: number;
  @ApiProperty() passedFixtures!: number;
  @ApiProperty() truePositives!: number;
  @ApiProperty() falsePositives!: number;
  @ApiProperty() falseNegatives!: number;
  @ApiProperty() duplicates!: number;
  @ApiProperty(nullableNumber) falsePositiveRate!: number | null;
  @ApiProperty() cleanFixtures!: number;
  @ApiProperty() cleanWithFindings!: number;
  @ApiProperty({ type: AccuracyDto }) rulesOnly!: AccuracyDto;
  @ApiProperty(nullableNumber) averageLatency!: number | null;
  @ApiProperty(nullableNumber) p50Latency!: number | null;
  @ApiProperty(nullableNumber) p95Latency!: number | null;
  @ApiProperty(nullableNumber) averageInputTokens!: number | null;
  @ApiProperty(nullableNumber) averageOutputTokens!: number | null;
  @ApiProperty() totalTokens!: number;
  @ApiProperty({ ...nullableNumber, description: 'US dollars at list price. Null when the price of the model is unknown.' }) estimatedCost!: number | null;
  @ApiProperty(nullableNumber) averageCost!: number | null;
  @ApiProperty() agentSteps!: number;
  @ApiProperty(nullableNumber) agentFailureRate!: number | null;
  @ApiProperty({ type: [CategoryMetricsDto] }) categories!: CategoryMetricsDto[];
}

export class EvaluationDetailDto extends EvaluationRunDto {
  @ApiProperty({ type: EvaluationMetricsDto }) metrics!: EvaluationMetricsDto;
}

export class ExpectedFindingDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ enum: FindingCategory }) category!: FindingCategory;
  @ApiProperty({ enum: FindingSeverity }) severity!: FindingSeverity;
  @ApiProperty() filePath!: string;
  @ApiProperty() startLine!: number;
  @ApiProperty() endLine!: number;
  @ApiProperty() found!: boolean;
}

export class MatchScoreDto implements MatchScore {
  @ApiProperty() location!: number;
  @ApiProperty() category!: number;
  @ApiProperty() concepts!: number;
  @ApiProperty() total!: number;
}

export class ReportedFindingDto implements MatchedFinding {
  @ApiProperty() title!: string;
  @ApiProperty() description!: string;
  @ApiProperty() impact!: string;
  @ApiProperty({ enum: FindingCategory }) category!: FindingCategory;
  @ApiProperty({ enum: FindingSeverity }) severity!: FindingSeverity;
  @ApiProperty() filePath!: string;
  @ApiProperty() lineNumber!: number;
  @ApiProperty() endLine!: number;
  @ApiProperty() confidence!: number;
  @ApiProperty({ enum: ['TRUE_POSITIVE', 'FALSE_POSITIVE', 'DUPLICATE'] }) outcome!: MatchOutcome;
  @ApiProperty({ type: String, nullable: true }) expectedId!: string | null;
  @ApiProperty({ type: String, enum: ['RULES', 'GEMINI_JUDGE'], nullable: true }) decidedBy!: 'RULES' | 'GEMINI_JUDGE' | null;
  @ApiProperty({ type: MatchScoreDto, nullable: true }) score!: MatchScoreDto | null;
}

export class EvaluationResultDto extends AccuracyDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() fixtureId!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: BugGroup }) group!: BugGroup;
  @ApiProperty({ type: String, nullable: true }) bugCategory!: string | null;
  @ApiProperty() language!: string;
  @ApiProperty() isCleanPR!: boolean;
  @ApiProperty({ enum: EvaluationResultStatus }) status!: EvaluationResultStatus;
  @ApiProperty({ type: String, nullable: true }) failureReason!: string | null;
  @ApiProperty({ description: 'Every expected bug was found and nothing else was reported' }) passed!: boolean;
  @ApiProperty() truePositives!: number;
  @ApiProperty() falsePositives!: number;
  @ApiProperty() falseNegatives!: number;
  @ApiProperty() duplicates!: number;
  @ApiProperty({ description: 'Milliseconds' }) latency!: number;
  @ApiProperty() inputTokens!: number;
  @ApiProperty() outputTokens!: number;
  @ApiProperty() tokenUsage!: number;
  @ApiProperty(nullableNumber) estimatedCost!: number | null;
  @ApiProperty({ type: [ExpectedFindingDto] }) expected!: ExpectedFindingDto[];
  @ApiProperty({ type: [ReportedFindingDto] }) findings!: ReportedFindingDto[];

  static from(result: EvaluationResult): EvaluationResultDto {
    const { evaluationRunId: _run, judgedMatches: _judged, agentSteps: _steps, failedSteps: _failed, createdAt: _at, ...rest } = result;
    return {
      ...rest,
      estimatedCost: rest.estimatedCost?.toNumber() ?? null,
      expected: rest.expected as unknown as ExpectedFindingDto[],
      findings: rest.findings as unknown as ReportedFindingDto[],
    };
  }
}

export class FixtureDto {
  @ApiProperty() fixtureId!: string;
  @ApiProperty() title!: string;
  @ApiProperty() repositoryLanguage!: string;
  @ApiProperty() baseCommit!: string;
  @ApiProperty() headCommit!: string;
  @ApiProperty({ type: [String] }) changedFiles!: string[];
  @ApiProperty({ enum: BugGroup }) group!: BugGroup;
  @ApiProperty({ type: String, nullable: true }) injectedBugCategory!: string | null;
  @ApiProperty() isCleanPR!: boolean;
  @ApiProperty({ enum: ['SYNTHETIC', 'REAL_WORLD'] }) source!: 'SYNTHETIC' | 'REAL_WORLD';
}

export class BenchmarkDto {
  @ApiProperty() name!: string;
  @ApiProperty() version!: string;
  @ApiProperty() geminiConfigured!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'The model that a Gemini evaluation would use' }) model!: string | null;
  @ApiProperty({ type: [FixtureDto] }) fixtures!: FixtureDto[];

  static from({ name, version, fixtures }: Benchmark, geminiConfigured: boolean, model: string): BenchmarkDto {
    return {
      name,
      version,
      geminiConfigured,
      model: model || null,
      fixtures: fixtures.map((fixture) => ({
        fixtureId: fixture.fixtureId,
        title: fixture.title,
        repositoryLanguage: fixture.repositoryLanguage,
        baseCommit: fixture.baseCommit,
        headCommit: fixture.headCommit,
        changedFiles: fixture.changedFiles,
        group: fixture.group,
        injectedBugCategory: fixture.injectedBugCategory,
        isCleanPR: fixture.isCleanPR,
        source: fixture.source.kind,
      })),
    };
  }
}
