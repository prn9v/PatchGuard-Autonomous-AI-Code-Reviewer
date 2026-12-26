import type {
  FindingCategory,
  FindingSeverity,
  FindingStatus,
  InvestigationPriority,
  InvestigationTaskStatus,
  RiskCategory,
  VerificationResultStatus,
  VerificationStatus,
} from '@prisma/client';
import type { SymbolKind } from '../tools/code-parser';
import type { Language } from '../tools/languages';

/** Everything in this file is stored in checkpoints, so it has to stay plain JSON. */

export interface ChangedFile {
  filePath: string;
  previousPath: string | null;
  /** GitHub's value: added, removed, modified, renamed … */
  status: string;
  language: Language | null;
  additions: number;
  deletions: number;
  imports: string[];
  /** For example `POST /payments/:id/refund`. */
  routes: string[];
  /** Why this file is not investigated. Null when it is. */
  skipReason: string | null;
}

export interface DiffLine {
  /** Line in the new file for added lines, in the old file for removed lines. */
  line: number;
  text: string;
}

export interface ParsedHunk {
  filePath: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  added: DiffLine[];
  removed: DiffLine[];
}

export interface DetectedSymbol {
  filePath: string;
  name: string;
  qualifiedName: string;
  kind: SymbolKind;
  change: 'ADDED' | 'MODIFIED' | 'REMOVED';
  /** Position in the new version. For removed symbols, the place it was removed from. */
  startLine: number;
  endLine: number;
  /** Set when the symbol handles a route. */
  route?: string;
}

/** Something a static rule noticed in the changed code. */
export interface RiskSignal {
  id: string;
  rule: string;
  riskCategory: RiskCategory;
  filePath: string;
  startLine: number;
  endLine: number;
  message: string;
  /**
   * Kinds of findings this signal supports. Empty for signals that only point
   * at a sensitive area.
   */
  supports: FindingCategory[];
}

export interface RiskAssessment {
  category: RiskCategory;
  level: InvestigationPriority;
  files: string[];
  reasons: string[];
}

export interface ContextRequest {
  symbol: string;
  filePath: string;
  reason: string;
}

export interface InvestigationTaskState {
  id: string;
  filePath: string;
  symbol: string | null;
  riskCategory: RiskCategory;
  hypothesis: string;
  priority: InvestigationPriority;
  reason: string;
  status: InvestigationTaskStatus;
  iteration: number;
  /** The first task of this line of investigation. Follow-up tasks share its code. */
  originId: string;
  /** VERIFY tasks only collect more code for findings that the critic could not judge. */
  purpose: 'INVESTIGATE' | 'VERIFY';
  requests: ContextRequest[];
  /** A person asked for it, so the model cannot dismiss it. */
  requested?: boolean;
}

export type CodeRelation =
  | 'changed'
  | 'caller'
  | 'callee'
  | 'middleware'
  | 'test'
  | 'config'
  | 'requested';

/** A piece of code worth reading. Only its position is stored; the text is read again when needed. */
export interface RelevantCode {
  filePath: string;
  name: string;
  startLine: number;
  endLine: number;
  relation: CodeRelation;
  /** Calls between this code and the changed function. */
  depth: number;
  /** Lines of investigation that need this code. See InvestigationTaskState.originId. */
  originIds: string[];
}

export interface ExploredFile {
  filePath: string;
  language: Language | null;
  lines: number;
  relations: CodeRelation[];
}

export interface EvidenceItem {
  filePath: string;
  startLine: number;
  endLine: number;
  quote: string;
  /** HEAD: code as it is after the change. REMOVED: a line this pull request deleted. */
  source: 'HEAD' | 'REMOVED';
}

export const REJECTION_REASONS = [
  'UNKNOWN_FILE',
  'INVALID_LINES',
  'EVIDENCE_NOT_FOUND',
  'NOT_RELATED_TO_CHANGE',
  'VAGUE',
  'STYLISTIC',
  'UNSUPPORTED_ASSUMPTION',
  'NOT_INTRODUCED_BY_PR',
  'FALSE_POSITIVE',
  'DUPLICATE',
  'INSUFFICIENT_EVIDENCE',
  /** A person asked for it to be investigated again. */
  'SUPERSEDED',
  'EXCLUDED_BY_PERSON',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export interface FindingState {
  findingId: string;
  taskId: string;
  title: string;
  category: FindingCategory;
  severity: FindingSeverity;
  filePath: string;
  lineNumber: number;
  endLine: number;
  description: string;
  evidence: EvidenceItem[];
  impact: string;
  suggestedFix: string | null;
  confidence: number;
  relatedSymbols: string[];
  verificationStatus: VerificationStatus;
  status: FindingStatus;
  rejectionReason: RejectionReason | null;
  criticNotes: string | null;
  /** ISO time of the last edit by a person. */
  editedAt?: string;
}

/** What running the code says about one finding. */
export interface FindingVerification {
  findingId: string;
  status: Extract<
    VerificationResultStatus,
    'VERIFIED' | 'PARTIALLY_VERIFIED' | 'NOT_REPRODUCED' | 'INCONCLUSIVE' | 'EXECUTION_FAILED'
  >;
  /** Names the evidence in full sentences. */
  explanation: string;
  /** The failing test or the rule behind the status. */
  source: string | null;
}

export interface FindingEdit {
  findingId: string;
  title?: string;
  description?: string;
  severity?: FindingSeverity;
  impact?: string;
  suggestedFix?: string | null;
  lineNumber?: number;
  endLine?: number;
  /** Leaves the finding out of the review. */
  exclude?: boolean;
}

/** The answer of a person, or of the clock, to an approval request. The paused graph continues with it. */
export type ApprovalDecision =
  | { action: 'APPROVE' }
  | { action: 'REJECT'; note: string | null }
  | { action: 'EDIT'; edits: FindingEdit[]; decidedAt: string }
  | { action: 'REINVESTIGATE'; note: string; findingIds: string[] }
  | { action: 'GENERATE_PATCHES'; findingIds: string[] }
  | { action: 'EXPIRE' };

/** Where the current round of investigation started, so that a repeated one has its own limits. */
export interface RoundBase {
  iterations: number;
  tokens: number;
}

export type ReviewOutcome = 'PUBLISHED' | 'REJECTED' | 'EXPIRED';

export interface HistoryEntry {
  at: string;
  agent: string;
  iteration: number;
  summary: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  requests: number;
}

export type WorkflowStatus =
  | 'PLANNING'
  | 'EXPLORING'
  | 'CLASSIFYING'
  | 'INVESTIGATING'
  | 'CRITIQUING'
  | 'VERIFYING'
  | 'AWAITING_APPROVAL'
  | 'GENERATING_FIXES'
  | 'PUBLISHING'
  | 'COMPLETED';
