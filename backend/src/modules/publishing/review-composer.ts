import type { FindingSeverity } from '@prisma/client';
import type { GithubReviewComment } from '../github/github.types';
import type { EvidenceItem, FindingState, FindingVerification } from '../ai/state/investigation.types';
import { parsePatch } from '../ai/tools/diff-parser';
import { redactSecrets } from '../ai/tools/redaction';
import { codeBlock, codeSpan, inline, neutralize } from './markdown';

const SEVERITIES: FindingSeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const MAX_INLINE_COMMENTS = 50;
/** GitHub's own limit is 65,536 characters. */
const MAX_BODY = 60_000;
const MAX_EVIDENCE = 3;

export type PublishableFinding = Omit<
  FindingState,
  'findingId' | 'taskId' | 'rejectionReason' | 'criticNotes' | 'relatedSymbols' | 'category' | 'editedAt'
> & { id: string; editedAt: Date | null };

export interface PublishablePatch {
  findingId: string;
  filePath: string;
  startLine: number;
  endLine: number;
  suggestedCode: string;
  unifiedDiff: string;
}

export interface ReviewContent {
  findings: PublishableFinding[];
  verifications: Pick<FindingVerification, 'findingId' | 'status' | 'explanation'>[];
  /** Only patches that a person approved. */
  patches: PublishablePatch[];
  files: { filename: string; status: string; patch?: string | null }[];
  minConfidence: number;
}

export interface ComposedComment extends GithubReviewComment {
  findingId: string;
}

export interface ComposedReview {
  body: string;
  comments: ComposedComment[];
  /** Findings that are described in the body, because their lines are not in the diff. */
  inSummary: string[];
  /** Findings that are not published, with the reason. */
  withheld: { findingId: string; reason: string }[];
}

/**
 * Writes the review from stored results alone. Every inline comment sits on
 * lines that GitHub's own diff contains. Nothing is moved to a line nearby.
 */
export function composeReview({ findings, verifications, patches, files, minConfidence }: ReviewContent): ComposedReview {
  const verdicts = new Map(verifications.map((verification) => [verification.findingId, verification]));
  const withheld: ComposedReview['withheld'] = [];
  const published = findings
    .filter((finding) => {
      const reason = reasonToWithhold(finding, verdicts.get(finding.id), minConfidence);
      if (reason) withheld.push({ findingId: finding.id, reason });
      return !reason;
    })
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || b.confidence - a.confidence);

  const comments: ComposedComment[] = [];
  const inSummary: PublishableFinding[] = [];
  for (const finding of published) {
    const patch = patches.find(({ findingId }) => findingId === finding.id);
    const position = comments.length < MAX_INLINE_COMMENTS ? positionOf(finding, patch, files) : null;
    if (!position) {
      inSummary.push(finding);
      continue;
    }
    const { startLine, endLine, replacesLines } = position;
    comments.push({
      findingId: finding.id,
      path: finding.filePath,
      body: describe(finding, verdicts.get(finding.id), patch, replacesLines),
      line: endLine,
      side: 'RIGHT',
      ...(startLine < endLine ? { start_line: startLine, start_side: 'RIGHT' as const } : {}),
    });
  }
  return {
    body: summaryOf(published, verdicts, inSummary, patches),
    comments,
    inSummary: inSummary.map(({ id }) => id),
    withheld,
  };
}

/** Speculation is not published. A person can vouch for a finding by editing it. */
function reasonToWithhold(
  { evidence, verificationStatus, confidence, editedAt }: PublishableFinding,
  verdict: Pick<FindingVerification, 'status'> | undefined,
  minConfidence: number,
): string | null {
  if (evidence.length === 0) return 'It has no evidence in the code.';
  if (verificationStatus === 'INSUFFICIENT_EVIDENCE') return 'Its evidence is not sufficient.';
  const backed = editedAt !== null || verificationStatus === 'CONFIRMED' || verdict?.status === 'VERIFIED' || verdict?.status === 'PARTIALLY_VERIFIED';
  return backed || confidence >= minConfidence
    ? null
    : `Its confidence is below ${Math.round(minConfidence * 100)}%, and no rule or test supports it. Edit it to vouch for it yourself.`;
}

function positionOf(finding: PublishableFinding, patch: PublishablePatch | undefined, files: ReviewContent['files']) {
  const file = files.find(({ filename }) => filename === finding.filePath);
  if (!file?.patch || file.status === 'removed') return null;
  const hunks = parsePatch(file.filename, file.patch)
    .filter(({ newLines }) => newLines > 0)
    .map(({ newStart, newLines }) => ({ startLine: newStart, endLine: newStart + newLines - 1 }));

  // GitHub replaces exactly the commented lines with a suggestion, so they have to be the same.
  const inOneHunk = patch && hunks.some((hunk) => patch.startLine >= hunk.startLine && patch.endLine <= hunk.endLine);
  if (patch?.filePath === finding.filePath && inOneHunk) {
    return { startLine: patch.startLine, endLine: patch.endLine, replacesLines: true };
  }
  for (const hunk of hunks) {
    const startLine = Math.max(hunk.startLine, finding.lineNumber);
    const endLine = Math.min(hunk.endLine, finding.endLine);
    if (startLine <= endLine) return { startLine, endLine, replacesLines: false };
  }
  return null;
}

function describe(
  finding: PublishableFinding,
  verdict: Pick<FindingVerification, 'status' | 'explanation'> | undefined,
  patch: PublishablePatch | undefined,
  replacesLines: boolean,
): string {
  const { severity, title, description, impact, evidence, suggestedFix } = finding;
  const sections = [
    `**[${severity}] ${inline(title)}**`,
    `**Description:**\n${neutralize(description)}`,
    `**Impact:**\n${neutralize(impact)}`,
    `**Evidence:**\n${evidence.slice(0, MAX_EVIDENCE).map(quote).join('\n')}`,
  ];
  if (verdict) sections.push(`**Verification: ${LABELS[verdict.status]}**\n${neutralize(verdict.explanation)}`);
  if (suggestedFix) sections.push(`**Suggested Fix:**\n${neutralize(suggestedFix)}`);
  if (patch) {
    sections.push(
      replacesLines
        ? codeBlock(patch.suggestedCode, 'suggestion')
        : `Proposed change:\n${codeBlock(patch.unifiedDiff.trimEnd(), 'diff')}`,
    );
  }
  return redactSecrets(sections.join('\n\n'));
}

const quote = ({ filePath, startLine, endLine, quote: code, source }: EvidenceItem): string => {
  const lines = startLine === endLine ? `line ${startLine}` : `lines ${startLine} to ${endLine}`;
  const place = source === 'REMOVED' ? `removed from ${codeSpan(filePath)}, old ${lines}` : `${codeSpan(filePath)}, ${lines}`;
  return `${place}\n${codeBlock(code)}`;
};

export const LABELS: Record<FindingVerification['status'], string> = {
  VERIFIED: 'verified by a test',
  PARTIALLY_VERIFIED: 'partially verified',
  NOT_REPRODUCED: 'not reproduced',
  INCONCLUSIVE: 'inconclusive',
  EXECUTION_FAILED: 'could not be tested',
};

function summaryOf(
  published: PublishableFinding[],
  verdicts: Map<string, Pick<FindingVerification, 'status' | 'explanation'>>,
  inSummary: PublishableFinding[],
  patches: PublishablePatch[],
): string {
  const statuses = published.map(({ id }) => verdicts.get(id)?.status).filter((status) => status !== undefined);
  const verification = (Object.keys(LABELS) as FindingVerification['status'][])
    .map((status) => ({ status, count: statuses.filter((other) => other === status).length }))
    .filter(({ count }) => count > 0)
    .map(({ status, count }) => `- ${count} ${LABELS[status]}`);
  const countOf = (severity: FindingSeverity) => published.filter((finding) => finding.severity === severity).length;
  const parts = [
    '## PatchGuard Automated Review',
    `### Summary\n\n- **Total findings:** ${published.length}\n- **Critical:** ${countOf('CRITICAL')}\n- **High:** ${countOf('HIGH')}\n- **Medium:** ${countOf('MEDIUM')}\n- **Low:** ${countOf('LOW')}`,
    `### Verification summary\n\n${verification.length > 0 ? verification.join('\n') : 'No finding was tested.'}`,
  ];
  const footer =
    'Found by an AI investigation and approved by a person before publication. Passing tests do not prove that a finding is wrong.';
  if (inSummary.length > 0) {
    parts.push('### Findings outside of the diff');
    let left = MAX_BODY - parts.join('\n\n').length - footer.length;
    for (const [index, finding] of inSummary.entries()) {
      const lines = finding.lineNumber === finding.endLine ? finding.lineNumber : `${finding.lineNumber}-${finding.endLine}`;
      const patch = patches.find(({ findingId }) => findingId === finding.id);
      const text = `${codeSpan(`${finding.filePath}:${lines}`)}\n\n${describe(finding, verdicts.get(finding.id), patch, false)}`;
      if (text.length > left - 200) {
        parts.push(`${inSummary.length - index} more findings did not fit. They are shown in PatchGuard.`);
        break;
      }
      left -= text.length + 10;
      parts.push(text);
    }
  }
  return [...parts, '---', footer].join('\n\n');
}
