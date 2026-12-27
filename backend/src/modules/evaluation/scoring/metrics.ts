import type { BugGroup, EvaluationResultStatus } from '@prisma/client';

/** A metric is null when its denominator is zero. That means "not measured", never 0 % or 100 %. */
const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);

export interface Counts {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
}

export interface Accuracy {
  precision: number | null;
  recall: number | null;
  f1Score: number | null;
}

export function accuracyOf({ truePositives, falsePositives, falseNegatives }: Counts): Accuracy {
  const precision = ratio(truePositives, truePositives + falsePositives);
  const recall = ratio(truePositives, truePositives + falseNegatives);
  // With bugs to find but no finding at all, precision is undefined and F1 is still 0.
  const f1Score = recall === null ? null : ratio(2 * truePositives, 2 * truePositives + falsePositives + falseNegatives);
  return { precision, recall, f1Score };
}

/** The nearest-rank percentile: a value that really occurred. */
export function percentile(values: number[], share: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)]!;
}

const average = (values: number[]): number | null => ratio(values.reduce((sum, value) => sum + value, 0), values.length);
const sum = <T>(items: T[], value: (item: T) => number): number => items.reduce((total, item) => total + value(item), 0);

export interface ScoredResult extends Counts {
  group: BugGroup;
  bugCategory: string | null;
  isCleanPR: boolean;
  status: EvaluationResultStatus;
  passed: boolean;
  duplicates: number;
  judgedMatches: number;
  latency: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCost: number | null;
  agentSteps: number;
  failedSteps: number;
}

export interface CategoryMetrics extends Counts, Accuracy {
  group: BugGroup;
  bugCategory: string | null;
  fixtures: number;
  passed: number;
}

export interface EvaluationMetrics extends Counts, Accuracy {
  /** Fixtures that were reviewed. Failed ones are not part of any accuracy metric. */
  measuredFixtures: number;
  failedFixtures: number;
  passedFixtures: number;
  duplicates: number;
  /** False positives divided by clean pull requests: FP / (FP + TN), with a whole pull request as the unit. */
  falsePositiveRate: number | null;
  cleanFixtures: number;
  cleanWithFindings: number;
  /** The accuracy if only the deterministic rules decided about matches. */
  rulesOnly: Accuracy;
  averageLatency: number | null;
  p50Latency: number | null;
  p95Latency: number | null;
  averageInputTokens: number | null;
  averageOutputTokens: number | null;
  totalTokens: number;
  /** Null when the price of the model is not known. */
  estimatedCost: number | null;
  averageCost: number | null;
  agentSteps: number;
  agentFailureRate: number | null;
  categories: CategoryMetrics[];
}

const countsOf = (results: ScoredResult[]): Counts => ({
  truePositives: sum(results, ({ truePositives }) => truePositives),
  falsePositives: sum(results, ({ falsePositives }) => falsePositives),
  falseNegatives: sum(results, ({ falseNegatives }) => falseNegatives),
});

/** Adds up all fixtures first and divides then, so that every finding has the same weight. */
export function summarizeResults(results: ScoredResult[]): EvaluationMetrics {
  const measured = results.filter(({ status }) => status === 'COMPLETED');
  const counts = countsOf(measured);
  const judged = sum(measured, ({ judgedMatches }) => judgedMatches);
  const clean = measured.filter(({ isCleanPR }) => isCleanPR);
  const cleanWithFindings = clean.filter(({ falsePositives }) => falsePositives > 0).length;
  const latencies = measured.map(({ latency }) => latency);
  const costs = results.map(({ estimatedCost }) => estimatedCost);
  const estimatedCost = costs.some((cost) => cost === null) ? null : sum(costs, (cost) => cost ?? 0);
  const agentSteps = sum(results, ({ agentSteps: steps }) => steps);

  const categories = new Map<string, ScoredResult[]>();
  for (const result of measured) {
    const key = `${result.group}/${result.bugCategory ?? ''}`;
    categories.set(key, [...(categories.get(key) ?? []), result]);
  }
  return {
    ...counts,
    ...accuracyOf(counts),
    measuredFixtures: measured.length,
    failedFixtures: results.length - measured.length,
    passedFixtures: measured.filter(({ passed }) => passed).length,
    duplicates: sum(measured, ({ duplicates }) => duplicates),
    falsePositiveRate: ratio(cleanWithFindings, clean.length),
    cleanFixtures: clean.length,
    cleanWithFindings,
    rulesOnly: accuracyOf({
      truePositives: counts.truePositives - judged,
      falsePositives: counts.falsePositives + judged,
      falseNegatives: counts.falseNegatives + judged,
    }),
    averageLatency: average(latencies),
    p50Latency: percentile(latencies, 0.5),
    p95Latency: percentile(latencies, 0.95),
    averageInputTokens: average(measured.map(({ inputTokens }) => inputTokens)),
    averageOutputTokens: average(measured.map(({ outputTokens }) => outputTokens)),
    totalTokens: sum(results, ({ inputTokens, outputTokens }) => inputTokens + outputTokens),
    estimatedCost: results.length === 0 ? null : estimatedCost,
    averageCost: estimatedCost === null ? null : ratio(estimatedCost, results.length),
    agentSteps,
    agentFailureRate: ratio(sum(results, ({ failedSteps }) => failedSteps), agentSteps),
    categories: [...categories.values()].map((group) => ({
      group: group[0]!.group,
      bugCategory: group[0]!.bugCategory,
      fixtures: group.length,
      passed: group.filter(({ passed }) => passed).length,
      ...countsOf(group),
      ...accuracyOf(countsOf(group)),
    })),
  };
}
