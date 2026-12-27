import { accuracyOf, percentile, type ScoredResult, summarizeResults } from './metrics';

const result = (overrides: Partial<ScoredResult> = {}): ScoredResult => ({
  group: 'SECURITY',
  bugCategory: 'SQL_INJECTION',
  isCleanPR: false,
  status: 'COMPLETED',
  passed: true,
  truePositives: 1,
  falsePositives: 0,
  falseNegatives: 0,
  duplicates: 0,
  judgedMatches: 0,
  latency: 100,
  inputTokens: 1_000,
  outputTokens: 100,
  estimatedCost: 0.01,
  agentSteps: 5,
  failedSteps: 0,
  ...overrides,
});
const missed = result({ passed: false, truePositives: 0, falseNegatives: 1 });
const clean = result({ group: 'CLEAN', bugCategory: null, isCleanPR: true, truePositives: 0 });

describe('accuracyOf', () => {
  it('computes precision, recall and F1', () => {
    const { precision, recall, f1Score } = accuracyOf({ truePositives: 6, falsePositives: 2, falseNegatives: 4 });
    expect(precision).toBe(0.75);
    expect(recall).toBe(0.6);
    expect(f1Score).toBeCloseTo((2 * 0.75 * 0.6) / (0.75 + 0.6));
  });

  it('does not invent values that are not defined', () => {
    expect(accuracyOf({ truePositives: 0, falsePositives: 0, falseNegatives: 3 })).toEqual({ precision: null, recall: 0, f1Score: 0 });
    expect(accuracyOf({ truePositives: 0, falsePositives: 0, falseNegatives: 0 })).toEqual({ precision: null, recall: null, f1Score: null });
  });
});

describe('percentile', () => {
  it('returns values that occurred', () => {
    const values = Array.from({ length: 20 }, (_, index) => 20 - index);
    expect([percentile(values, 0.5), percentile(values, 0.95), percentile([7], 0.95), percentile([], 0.5)]).toEqual([10, 19, 7, null]);
  });
});

describe('summarizeResults', () => {
  it('uses whole clean pull requests for the false positive rate', () => {
    const noisy = { ...clean, passed: false, falsePositives: 3 };
    const metrics = summarizeResults([result(), missed, clean, clean, clean, noisy]);
    expect(metrics).toMatchObject({ falsePositiveRate: 0.25, cleanFixtures: 4, cleanWithFindings: 1, precision: 0.25, recall: 0.5, passedFixtures: 4 });
  });

  it('keeps failed fixtures out of the accuracy, but counts their steps and cost', () => {
    const failed = result({ status: 'FAILED', passed: false, truePositives: 0, latency: 9_999, failedSteps: 1, estimatedCost: 0.02 });
    const metrics = summarizeResults([result(), failed]);
    expect(metrics).toMatchObject({ recall: 1, measuredFixtures: 1, failedFixtures: 1, agentFailureRate: 0.1, averageLatency: 100, totalTokens: 2_200 });
    expect(metrics.estimatedCost).toBeCloseTo(0.03);
  });

  it('shows what the rules alone would have decided', () => {
    const judged = result({ judgedMatches: 1 });
    expect(summarizeResults([result(), judged]).rulesOnly).toEqual({ precision: 0.5, recall: 0.5, f1Score: 0.5 });
  });

  it('has no cost when a price is unknown, and nothing at all without results', () => {
    expect(summarizeResults([result(), result({ estimatedCost: null })]).estimatedCost).toBeNull();
    expect(summarizeResults([])).toMatchObject({ precision: null, falsePositiveRate: null, estimatedCost: null, averageLatency: null, categories: [] });
  });

  it('groups by kind of bug', () => {
    const { categories } = summarizeResults([result(), missed, clean]);
    expect(categories).toHaveLength(2);
    expect(categories[0]).toMatchObject({ bugCategory: 'SQL_INJECTION', fixtures: 2, passed: 1, recall: 0.5 });
  });
});
