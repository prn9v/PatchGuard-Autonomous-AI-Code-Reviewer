import type { Prisma } from '@prisma/client';
import type { ScoredResult } from './metrics';

/** Everything that the metrics need, without the findings themselves. */
export const resultMetrics = {
  group: true,
  bugCategory: true,
  isCleanPR: true,
  status: true,
  passed: true,
  truePositives: true,
  falsePositives: true,
  falseNegatives: true,
  duplicates: true,
  judgedMatches: true,
  latency: true,
  inputTokens: true,
  outputTokens: true,
  estimatedCost: true,
  agentSteps: true,
  failedSteps: true,
} satisfies Prisma.EvaluationResultSelect;

export const toScoredResult = (
  result: Prisma.EvaluationResultGetPayload<{ select: typeof resultMetrics }>,
): ScoredResult => ({ ...result, estimatedCost: result.estimatedCost?.toNumber() ?? null });
