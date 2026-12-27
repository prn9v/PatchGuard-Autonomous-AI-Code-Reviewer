/** Mirrors the analytics and evaluation DTOs of the NestJS API. Null means "not measured". */
import type { FindingCategory, ReviewStatus, Severity } from "@/types/api";

export const EVALUATION_ENGINES = ["GEMINI", "STATIC_RULES"] as const;
export type EvaluationEngine = (typeof EVALUATION_ENGINES)[number];
export type EvaluationStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
export const BUG_GROUPS = ["SECURITY", "LOGIC", "REGRESSION", "CONCURRENCY", "CLEAN"] as const;
export type BugGroup = (typeof BUG_GROUPS)[number];

interface Period {
  from: string;
  to: string;
}

interface Accuracy {
  precision: number | null;
  recall: number | null;
  f1Score: number | null;
}

export interface BenchmarkSummary extends Accuracy {
  evaluationId: string;
  engine: EvaluationEngine;
  model: string | null;
  datasetVersion: string;
  totalFixtures: number;
  falsePositiveRate: number | null;
  completedAt: string;
}

export interface Overview {
  period: Period;
  pullRequestsReviewed: number;
  reviewsFinished: number;
  reviewsFailed: number;
  findings: number;
  criticalVulnerabilities: number;
  verifiedFindings: number;
  /** Milliseconds. */
  averageReviewTime: number | null;
  totalTokens: number;
  /** US dollars. Null when the price of a model is unknown. */
  estimatedCost: number | null;
  agentFailureRate: number | null;
  testExecutionSuccessRate: number | null;
  benchmark: BenchmarkSummary | null;
}

export interface CategoryMetrics extends Accuracy {
  group: BugGroup;
  bugCategory: string | null;
  fixtures: number;
  passed: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
}

export interface AccuracyAnalytics {
  period: Period;
  engine: EvaluationEngine;
  latest: BenchmarkSummary | null;
  history: BenchmarkSummary[];
  categories: CategoryMetrics[];
}

export interface FalsePositives {
  period: Period;
  benchmark: BenchmarkSummary | null;
  accepted: number;
  rejectedByCritic: number;
  rejectedByPeople: number;
  dismissalRate: number | null;
  reviewsRejected: number;
  reasons: { reason: string; count: number }[];
  categories: { category: FindingCategory; accepted: number; rejected: number }[];
}

export interface Latency {
  period: Period;
  reviews: number;
  average: number | null;
  p50: number | null;
  p95: number | null;
  agentFailureRate: number | null;
  days: { day: string; reviews: number; average: number | null; p50: number | null; p95: number | null }[];
  agents: { agentName: string; steps: number; failures: number; average: number; p95: number }[];
  sandbox: { runs: number; average: number | null; p95: number | null; total: number; successRate: number | null };
}

interface Usage {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCost: number | null;
}

export interface TokenUsage extends Usage {
  period: Period;
  reviews: number;
  averageInputTokens: number | null;
  averageOutputTokens: number | null;
  averageCost: number | null;
  days: (Usage & { day: string })[];
  agents: (Usage & { name: string })[];
  models: (Usage & { name: string })[];
  evaluations: Usage;
}

export interface ReviewHistoryItem {
  reviewId: string;
  status: ReviewStatus;
  pullRequestId: string;
  prNumber: number;
  title: string;
  repositoryFullName: string;
  startedAt: string;
  duration: number | null;
  findings: number;
  criticalFindings: number;
  verifiedFindings: number;
  tokens: number;
  estimatedCost: number | null;
  sandboxTime: number | null;
}

export interface SystemState {
  queues: { name: string; workers: number; waiting: number; active: number; delayed: number; failed: number }[];
  history: { name: string; points: { at: string; value: number }[] }[];
}

export interface EvaluationRun extends Accuracy {
  id: string;
  benchmarkName: string;
  datasetVersion: string;
  engine: EvaluationEngine;
  model: string | null;
  /** Empty for the whole benchmark. */
  groups: BugGroup[];
  judgeEnabled: boolean;
  judgeAccuracy: number | null;
  status: EvaluationStatus;
  failureReason: string | null;
  totalFixtures: number;
  completedFixtures: number;
  passedFixtures: number;
  falsePositiveRate: number | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface EvaluationMetrics extends Accuracy {
  measuredFixtures: number;
  failedFixtures: number;
  passedFixtures: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  duplicates: number;
  falsePositiveRate: number | null;
  cleanFixtures: number;
  cleanWithFindings: number;
  rulesOnly: Accuracy;
  averageLatency: number | null;
  p50Latency: number | null;
  p95Latency: number | null;
  averageInputTokens: number | null;
  averageOutputTokens: number | null;
  totalTokens: number;
  estimatedCost: number | null;
  averageCost: number | null;
  agentSteps: number;
  agentFailureRate: number | null;
  categories: CategoryMetrics[];
}

export type EvaluationDetail = EvaluationRun & { metrics: EvaluationMetrics };

export interface EvaluationResult extends Accuracy {
  id: string;
  fixtureId: string;
  title: string;
  group: BugGroup;
  bugCategory: string | null;
  language: string;
  isCleanPR: boolean;
  status: "COMPLETED" | "FAILED";
  failureReason: string | null;
  passed: boolean;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  latency: number;
  tokenUsage: number;
  estimatedCost: number | null;
  expected: {
    id: string;
    title: string;
    description: string;
    category: FindingCategory;
    severity: Severity;
    filePath: string;
    startLine: number;
    endLine: number;
    found: boolean;
  }[];
  findings: {
    title: string;
    description: string;
    category: FindingCategory;
    severity: Severity;
    filePath: string;
    lineNumber: number;
    endLine: number;
    outcome: "TRUE_POSITIVE" | "FALSE_POSITIVE" | "DUPLICATE";
    decidedBy: "RULES" | "GEMINI_JUDGE" | null;
  }[];
}

export interface Benchmark {
  name: string;
  version: string;
  geminiConfigured: boolean;
  model: string | null;
  fixtures: { fixtureId: string; group: BugGroup; isCleanPR: boolean; source: "SYNTHETIC" | "REAL_WORLD" }[];
}
