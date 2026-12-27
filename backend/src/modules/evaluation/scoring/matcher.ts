import type { FindingCategory, FindingSeverity } from '@prisma/client';
import type { ExpectedFinding } from '../benchmark/fixture';

/** A finding as an engine reports it. */
export interface ReportedFinding {
  title: string;
  description: string;
  impact: string;
  category: FindingCategory;
  severity: FindingSeverity;
  filePath: string;
  lineNumber: number;
  endLine: number;
  confidence: number;
}

export type MatchOutcome = 'TRUE_POSITIVE' | 'FALSE_POSITIVE' | 'DUPLICATE';

export interface MatchScore {
  /** Each from 0 to 1. */
  location: number;
  category: number;
  concepts: number;
  total: number;
}

export interface MatchedFinding extends ReportedFinding {
  outcome: MatchOutcome;
  /** The expected bug that it describes. */
  expectedId: string | null;
  /** Null for false positives. */
  decidedBy: 'RULES' | 'GEMINI_JUDGE' | null;
  /** The best score against any expected bug of the fixture. Null for clean pull requests. */
  score: MatchScore | null;
}

export interface MatchResult {
  findings: MatchedFinding[];
  missed: string[];
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  duplicates: number;
  judgedMatches: number;
}

/** Lines around the bug that still count as the same place. */
const NEAR_LINES = 5;
/** Beyond this distance the finding is about other code. */
const FAR_LINES = 25;
const WEIGHTS = { location: 0.3, category: 0.2, concepts: 0.5 };
export const MATCH_THRESHOLD = 0.65;
/** Below this, not even the judge is asked. */
export const POSSIBLE_THRESHOLD = 0.4;

export type Verdict = 'MATCH' | 'POSSIBLE' | 'NO_MATCH';

/** 1 near the bug, falling to 0 at `FAR_LINES`. */
function locationScore(finding: ReportedFinding, expected: ExpectedFinding): number {
  if (finding.filePath !== expected.filePath) return 0;
  const distance = Math.max(0, expected.startLine - finding.endLine, finding.lineNumber - expected.endLine);
  if (distance <= NEAR_LINES) return 1;
  return Math.max(0, 1 - (distance - NEAR_LINES) / (FAR_LINES - NEAR_LINES));
}

function categoryScore({ category }: ReportedFinding, expected: ExpectedFinding): number {
  if (category === expected.category) return 1;
  return expected.alsoAccepted.includes(category) ? 0.75 : 0;
}

/** The share of concept groups that the text of the finding mentions. */
function conceptScore({ title, description, impact }: ReportedFinding, { concepts }: ExpectedFinding): number {
  const text = `${title}\n${description}\n${impact}`.toLowerCase();
  const mentioned = concepts.filter((words) => words.some((word) => text.includes(word)));
  return mentioned.length / concepts.length;
}

export function scoreMatch(finding: ReportedFinding, expected: ExpectedFinding): MatchScore {
  const location = locationScore(finding, expected);
  const category = categoryScore(finding, expected);
  const concepts = conceptScore(finding, expected);
  const total = location * WEIGHTS.location + category * WEIGHTS.category + concepts * WEIGHTS.concepts;
  return { location, category, concepts, total: Math.round(total * 1_000) / 1_000 };
}

/**
 * Place and meaning are both required. A finding at the right line about
 * something else is a false positive, however well its category fits.
 */
export function verdictOf({ location, concepts, total }: MatchScore): Verdict {
  if (location === 0) return 'NO_MATCH';
  if (concepts === 1 && total >= MATCH_THRESHOLD) return 'MATCH';
  return total >= POSSIBLE_THRESHOLD ? 'POSSIBLE' : 'NO_MATCH';
}

/** Tells whether a finding and a bug that the rules could not decide are the same. */
export type Judge = (finding: ReportedFinding, expected: ExpectedFinding) => Promise<boolean>;

/**
 * Assigns findings to expected bugs, best score first, at most one finding for
 * each bug. Another finding about a bug that is already matched is a duplicate.
 */
export async function matchFindings(reported: ReportedFinding[], expected: ExpectedFinding[], judge?: Judge): Promise<MatchResult> {
  const pairs = reported.flatMap((finding, index) =>
    expected.map((bug) => ({ index, bug, score: scoreMatch(finding, bug) })),
  );
  pairs.sort((a, b) => b.score.total - a.score.total || a.index - b.index);

  const findings = reported.map(
    (finding, index): MatchedFinding => ({
      ...finding,
      outcome: 'FALSE_POSITIVE',
      expectedId: null,
      decidedBy: null,
      score: pairs.find((pair) => pair.index === index)?.score ?? null,
    }),
  );
  const matched = new Set<string>();
  const assign = (index: number, bug: ExpectedFinding, decidedBy: 'RULES' | 'GEMINI_JUDGE') => {
    const finding = findings[index]!;
    finding.outcome = matched.has(bug.id) ? 'DUPLICATE' : 'TRUE_POSITIVE';
    finding.expectedId = bug.id;
    finding.decidedBy = decidedBy;
    matched.add(bug.id);
  };

  // A finding can describe a second bug only if its first choice is taken, so free bugs come first.
  const certain = pairs.filter(({ score }) => verdictOf(score) === 'MATCH');
  for (const { index, bug } of certain) {
    if (!findings[index]!.decidedBy && !matched.has(bug.id)) assign(index, bug, 'RULES');
  }
  for (const { index, bug } of certain) if (!findings[index]!.decidedBy) assign(index, bug, 'RULES');
  if (judge) {
    for (const { index, bug, score } of pairs) {
      if (findings[index]!.decidedBy || verdictOf(score) !== 'POSSIBLE') continue;
      if (await judge(reported[index]!, bug)) assign(index, bug, 'GEMINI_JUDGE');
    }
  }

  const count = (outcome: MatchOutcome) => findings.filter((finding) => finding.outcome === outcome).length;
  const truePositives = count('TRUE_POSITIVE');
  return {
    findings,
    missed: expected.filter(({ id }) => !matched.has(id)).map(({ id }) => id),
    truePositives,
    falsePositives: count('FALSE_POSITIVE'),
    falseNegatives: expected.length - truePositives,
    duplicates: count('DUPLICATE'),
    judgedMatches: findings.filter(({ outcome, decidedBy }) => outcome === 'TRUE_POSITIVE' && decidedBy === 'GEMINI_JUDGE').length,
  };
}
