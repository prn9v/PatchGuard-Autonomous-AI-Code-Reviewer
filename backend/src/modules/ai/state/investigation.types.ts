import type {
  FindingCategory,
  FindingSeverity,
  FindingStatus,
  InvestigationPriority,
  InvestigationTaskStatus,
  RiskCategory,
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
}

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

export type WorkflowStatus = 'PLANNING' | 'EXPLORING' | 'CLASSIFYING' | 'INVESTIGATING' | 'CRITIQUING' | 'COMPLETED';
