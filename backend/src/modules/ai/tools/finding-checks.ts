import type {
  DetectedSymbol,
  EvidenceItem,
  FindingState,
  ParsedHunk,
  RejectionReason,
  RiskSignal,
} from '../state/investigation.types';
import type { LineRange } from './code-parser';
import { overlaps, touchedRanges } from './diff-parser';
import { withoutHidden } from './hidden-text';
import type { SourceFile } from './repository-reader';

/** How far a finding may be from its evidence before its lines are corrected. */
const NEAR_LINES = 15;
const MIN_QUOTE_LENGTH = 6;
const MIN_DESCRIPTION_LENGTH = 40;

export type CheckResult =
  | { ok: true; finding: FindingState }
  | { ok: false; reason: RejectionReason; notes: string };

export interface CheckContext {
  read: (path: string) => Promise<SourceFile | null>;
  hunks: ParsedHunk[];
  symbols: DetectedSymbol[];
}

const normalize = (text: string): string => withoutHidden(text).replace(/\s+/g, ' ').trim();
/** Models sometimes copy the printed line number along with the code. */
const withoutGutter = (text: string): string => text.replace(/^[+\- ]?\s*\d+ \| ?/, '');

/** Finds quoted code in a file. Of several matches, the one nearest to the claimed line wins. */
export function locateQuote(lines: string[], quote: string, claimedLine: number): LineRange | null {
  const wanted = quote.split('\n').map((line) => normalize(withoutGutter(line))).filter(Boolean);
  if (wanted.join('').replace(/\W/g, '').length < MIN_QUOTE_LENGTH) return null;
  const content = lines
    .map((text, index) => ({ text: normalize(text), line: index + 1 }))
    .filter(({ text }) => text !== '');

  let best: LineRange | null = null;
  for (let start = 0; start + wanted.length <= content.length; start += 1) {
    const matches = wanted.every((text, offset) => {
      const candidate = content[start + offset]!.text;
      // The first and last quoted line may be cut off in the middle.
      return offset === 0 || offset === wanted.length - 1 ? candidate.includes(text) : candidate === text;
    });
    if (!matches) continue;
    const range = { startLine: content[start]!.line, endLine: content[start + wanted.length - 1]!.line };
    if (!best || Math.abs(range.startLine - claimedLine) < Math.abs(best.startLine - claimedLine)) best = range;
  }
  return best;
}

/**
 * Checks a finding against the repository without a model: the file and lines
 * exist, the quoted code is really there, and it has to do with the change.
 */
export async function checkFinding(finding: FindingState, context: CheckContext): Promise<CheckResult> {
  const reject = (reason: RejectionReason, notes: string): CheckResult => ({ ok: false, reason, notes });

  if (finding.description.length < MIN_DESCRIPTION_LENGTH || finding.impact.length < 10 || finding.title.length < 8) {
    return reject('VAGUE', 'The finding does not explain what goes wrong and what follows from it.');
  }
  const file = await context.read(finding.filePath);
  if (!file) return reject('UNKNOWN_FILE', `${finding.filePath} cannot be read at the reviewed commit.`);
  const { lineNumber, endLine } = finding;
  if (lineNumber < 1 || endLine < lineNumber || endLine > file.lines.length) {
    return reject('INVALID_LINES', `Lines ${lineNumber} to ${endLine} do not exist. The file has ${file.lines.length} lines.`);
  }

  const evidence = await verifyEvidence(finding.evidence, context);
  if (evidence.length === 0) {
    return reject('EVIDENCE_NOT_FOUND', 'None of the quoted code exists in the reviewed commit or among the removed lines.');
  }

  const touched = context.hunks.flatMap((hunk) => touchedRanges(hunk).map((range) => ({ filePath: hunk.filePath, ...range })));
  const range = supportedRange(finding, evidence, touched);
  if (!range) return reject('INVALID_LINES', 'The lines have no connection to the quoted code or to the change.');

  const changedAreas = [...touched, ...context.symbols];
  const isChanged = (item: LineRange & { filePath: string }) =>
    changedAreas.some((area) => area.filePath === item.filePath && overlaps(area, item));
  const related =
    evidence.some((item) => item.source === 'REMOVED' || isChanged(item)) || isChanged({ filePath: finding.filePath, ...range });
  if (!related) return reject('NOT_RELATED_TO_CHANGE', 'Neither the lines nor the evidence belong to code that this pull request changed.');

  return { ok: true, finding: { ...finding, lineNumber: range.startLine, endLine: range.endLine, evidence } };
}

async function verifyEvidence(items: EvidenceItem[], { read, hunks }: CheckContext): Promise<EvidenceItem[]> {
  const verified: EvidenceItem[] = [];
  for (const item of items) {
    if (item.source === 'REMOVED') {
      const removed = hunks.filter(({ filePath }) => filePath === item.filePath).flatMap((hunk) => hunk.removed);
      const at = locateQuote(removed.map(({ text }) => text), item.quote, 0);
      if (at) verified.push({ ...item, startLine: removed[at.startLine - 1]!.line, endLine: removed[at.endLine - 1]!.line });
      continue;
    }
    const file = await read(item.filePath);
    const at = file && locateQuote(file.lines, item.quote, item.startLine);
    if (at) verified.push({ ...item, ...at });
  }
  return verified;
}

/** Keeps lines that fit the evidence, and moves the others to where the evidence is. */
function supportedRange(
  { filePath, lineNumber, endLine }: FindingState,
  evidence: EvidenceItem[],
  touched: (LineRange & { filePath: string })[],
): LineRange | null {
  const claimed = { startLine: lineNumber, endLine };
  const near = { startLine: lineNumber - NEAR_LINES, endLine: endLine + NEAR_LINES };
  const inFile = evidence.filter((item) => item.source === 'HEAD' && item.filePath === filePath);
  if (inFile.some((item) => overlaps(item, near))) return claimed;
  if (inFile[0]) return { startLine: inFile[0].startLine, endLine: inFile[0].endLine };
  return touched.some((area) => area.filePath === filePath && overlaps(area, near)) ? claimed : null;
}

const SEVERITY_RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;

const words = (text: string): Set<string> => new Set(text.toLowerCase().match(/[a-z0-9_]{4,}/g) ?? []);

function similarity(a: string, b: string): number {
  const [left, right] = [words(a), words(b)];
  const shared = [...left].filter((word) => right.has(word)).length;
  const total = left.size + right.size - shared;
  return total === 0 ? 0 : shared / total;
}

/** Same place and same problem, whatever words are used for it. */
export function isDuplicate(a: FindingState, b: FindingState): boolean {
  if (a.filePath !== b.filePath) return false;
  const near = { startLine: a.lineNumber - 3, endLine: a.endLine + 3 };
  if (!overlaps(near, { startLine: b.lineNumber, endLine: b.endLine })) return false;
  return a.category === b.category || similarity(`${a.title} ${a.description}`, `${b.title} ${b.description}`) >= 0.4;
}

/** Splits off duplicates. Accepted findings win, then higher severity, then higher confidence. */
export function separateDuplicates(
  candidates: FindingState[],
  accepted: FindingState[],
): { unique: FindingState[]; duplicates: { finding: FindingState; of: FindingState }[] } {
  const ranked = [...candidates].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.confidence - a.confidence,
  );
  const unique: FindingState[] = [];
  const duplicates: { finding: FindingState; of: FindingState }[] = [];
  for (const finding of ranked) {
    const of = [...accepted, ...unique].find((other) => isDuplicate(finding, other));
    if (of) duplicates.push({ finding, of });
    else unique.push(finding);
  }
  return { unique, duplicates };
}

/** The static rule that independently points at the same problem, if there is one. */
export function corroboratingSignal(finding: FindingState, signals: RiskSignal[]): RiskSignal | undefined {
  const near = { startLine: finding.lineNumber - 5, endLine: finding.endLine + 5 };
  return signals.find(
    (signal) =>
      signal.supports.includes(finding.category) && signal.filePath === finding.filePath && overlaps(signal, near),
  );
}

export const lowerSeverity = <T extends keyof typeof SEVERITY_RANK>(a: T, b: T): T =>
  SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
