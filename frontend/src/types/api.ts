/** Mirrors the response DTOs of the NestJS API. Dates arrive as ISO strings. */

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

export interface ApiErrorBody {
  error: {
    statusCode: number;
    code: string;
    message: string;
    details?: unknown;
  };
}

export type SortOrder = "asc" | "desc";

export type UserRole = "USER" | "ADMIN";

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  githubUserId: string | null;
  avatarUrl: string | null;
  createdAt: string;
}

export const CONNECTION_STATUSES = ["CONNECTED", "DISCONNECTED", "SUSPENDED", "UNINSTALLED"] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export interface Repository {
  id: string;
  githubRepoId: string;
  name: string;
  fullName: string;
  owner: string;
  defaultBranch: string;
  isActive: boolean;
  connectionStatus: ConnectionStatus;
  pullRequestCount: number;
  lastActivityAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const PULL_REQUEST_STATUSES = ["OPEN", "CLOSED", "MERGED"] as const;
export type PullRequestStatus = (typeof PULL_REQUEST_STATUSES)[number];

export const REVIEW_STATUSES = ["PENDING", "RUNNING", "AWAITING_APPROVAL", "COMPLETED", "FAILED", "CANCELLED"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface PullRequest {
  id: string;
  prNumber: number;
  title: string;
  author: string;
  authorAvatarUrl: string | null;
  htmlUrl: string;
  sourceBranch: string;
  targetBranch: string;
  status: PullRequestStatus;
  reviewStatus: ReviewStatus | null;
  repository: { id: string; fullName: string };
  createdAt: string;
  updatedAt: string;
}

export interface ImportResult {
  /** False while the import goes on in the background. */
  finished: boolean;
  repositories: number;
  updated: number;
  /** Accounts and repositories that could not be read completely. */
  failed: string[];
}

export interface PullRequestCommit {
  sha: string;
  message: string;
  authorName: string;
  committedAt: string | null;
}

export interface ReviewSummary {
  id: string;
  status: ReviewStatus;
  commitSha: string;
  totalFindings: number;
  summary: string | null;
  failureReason: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface PullRequestDetail extends PullRequest {
  description: string | null;
  commitSha: string;
  baseCommitSha: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  commitCount: number;
  commits: PullRequestCommit[];
  reviews: ReviewSummary[];
}

export interface PullRequestFile {
  id: string;
  filename: string;
  previousFilename: string | null;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch: string | null;
}

export interface Review extends ReviewSummary {
  pullRequest: {
    id: string;
    prNumber: number;
    title: string;
    repositoryId: string;
    repositoryFullName: string;
  };
}

export interface GithubInstallation {
  installationId: string;
  accountLogin: string;
  accountType: "USER" | "ORGANIZATION";
  suspended: boolean;
  repositoryCount: number;
}

export interface GithubStatus {
  configured: boolean;
  connected: boolean;
  installations: GithubInstallation[];
}

export interface GithubConnectUrls {
  installUrl: string;
  authorizeUrl: string;
}

export interface GithubConnection {
  githubLogin: string;
  repositoryCount: number;
}

export const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const FINDING_CATEGORIES = [
  "LOGIC_BUG",
  "SECURITY_VULNERABILITY",
  "MISSING_AUTHENTICATION",
  "MISSING_AUTHORIZATION",
  "SQL_INJECTION",
  "API_CONTRACT",
  "ERROR_HANDLING",
  "DATABASE_CONSISTENCY",
  "CONCURRENCY",
  "RACE_CONDITION",
  "PAYMENT_STATE_TRANSITION",
  "REGRESSION",
] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export type RiskCategory =
  | "AUTHENTICATION_AUTHORIZATION"
  | "PAYMENTS"
  | "DATABASE"
  | "PUBLIC_API"
  | "ASYNC_WORKERS"
  | "CONCURRENCY"
  | "ERROR_HANDLING"
  | "INPUT_VALIDATION"
  | "CONFIGURATION"
  | "BUSINESS_LOGIC";

export type Priority = "HIGH" | "MEDIUM" | "LOW";
export type FindingStatus = "CANDIDATE" | "ACCEPTED" | "REJECTED";
export type VerificationStatus = "CONFIRMED" | "POTENTIAL" | "INSUFFICIENT_EVIDENCE";

export interface Evidence {
  filePath: string;
  startLine: number;
  endLine: number;
  quote: string;
  /** REMOVED quotes a line that the pull request deletes. */
  source: "HEAD" | "REMOVED";
}

export interface Finding {
  id: string;
  title: string;
  category: FindingCategory;
  severity: Severity;
  filePath: string;
  lineNumber: number;
  endLine: number;
  description: string;
  evidence: Evidence[];
  impact: string;
  suggestedFix: string | null;
  /** From 0 to 1. */
  confidence: number;
  relatedSymbols: string[];
  verificationStatus: VerificationStatus;
  status: FindingStatus;
  rejectionReason: string | null;
  criticNotes: string | null;
  /** When a person last changed the text. */
  editedAt: string | null;
  /** What running the code showed. Null before the sandbox was used. */
  verification: { status: SandboxVerdict; explanation: string; source: string | null } | null;
  createdAt: string;
}

export type SandboxVerdict =
  | "VERIFIED"
  | "PARTIALLY_VERIFIED"
  | "NOT_REPRODUCED"
  | "INCONCLUSIVE"
  | "EXECUTION_FAILED";

export interface VerificationStep {
  kind: "install" | "test" | "analysis";
  tool: string;
  command: string;
  outcome: "PASSED" | "FAILED" | "ERROR" | "TIMEOUT" | "OUT_OF_MEMORY";
  exitCode: number | null;
  /** Milliseconds. */
  durationMs: number;
  testCount: number;
  stdout: string;
  stderr: string;
}

export interface VerificationResult {
  id: string;
  findingId: string | null;
  kind: "FINDING" | "TEST" | "ANALYSIS";
  testName: string;
  status: SandboxVerdict | "PASSED" | "FAILED" | "SKIPPED";
  output: string | null;
  errorOutput: string | null;
}

/** One project of one commit, executed in the sandbox. */
export interface VerificationRun {
  id: string;
  status: "RUNNING" | "COMPLETED" | "SKIPPED" | "EXECUTION_FAILED";
  /** BASE is the commit before the change. */
  target: "HEAD" | "BASE";
  executionEnvironment: string | null;
  projectRoot: string;
  commitSha: string;
  startedAt: string;
  completedAt: string | null;
  duration: number | null;
  exitCode: number | null;
  notes: string[];
  steps: VerificationStep[];
  results: VerificationResult[];
}

export interface Person {
  id: string;
  name: string;
}

export type ApprovalStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "EDITED"
  | "PATCHES_REQUESTED"
  | "REINVESTIGATION_REQUESTED"
  | "EXPIRED"
  | "CANCELLED";

export interface ApprovalRequest {
  id: string;
  revision: number;
  status: ApprovalStatus;
  requestedBy: Person | null;
  decidedBy: Person | null;
  note: string | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

export interface ApprovalState {
  reviewStatus: ReviewStatus;
  /** The request that waits for an answer. */
  current: ApprovalRequest | null;
  /** Latest first. */
  history: ApprovalRequest[];
  canDecide: boolean;
  /** Why this person cannot decide. */
  reason: string | null;
}

export interface FindingEdit {
  findingId: string;
  title?: string;
  description?: string;
  severity?: Severity;
  impact?: string;
  suggestedFix?: string | null;
  lineNumber?: number;
  endLine?: number;
  exclude?: boolean;
}

export interface SuggestedPatch {
  id: string;
  findingId: string;
  findingTitle: string;
  status: "PROPOSED" | "APPROVED" | "REJECTED" | "INVALID";
  filePath: string;
  startLine: number;
  endLine: number;
  originalCode: string;
  suggestedCode: string;
  unifiedDiff: string;
  explanation: string;
  failureReason: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface InlineComment {
  findingId: string;
  path: string;
  line: number;
  startLine: number | null;
  /** Markdown. */
  body: string;
}

export interface PublishedReview {
  id: string;
  githubReviewId: string | null;
  reviewStatus: "PUBLISHING" | "PUBLISHED" | "FAILED";
  htmlUrl: string | null;
  body: string;
  comments: InlineComment[];
  failureReason: string | null;
  publishedBy: Person | null;
  publishedAt: string | null;
  createdAt: string;
}

export interface Publication {
  /** Only while the review waits for approval. */
  preview: {
    body: string;
    comments: InlineComment[];
    /** Findings described in the summary, because their lines are not in the diff. */
    inSummary: string[];
    withheld: { findingId: string; reason: string }[];
  } | null;
  /** Latest first. */
  reviews: PublishedReview[];
}

export interface InvestigatedFile {
  filePath: string;
  previousPath: string | null;
  status: string;
  language: string | null;
  additions: number;
  deletions: number;
  routes: string[];
  /** Null when the file is investigated. */
  skipReason: string | null;
}

export interface RiskAssessment {
  category: RiskCategory;
  level: Priority;
  files: string[];
  reasons: string[];
}

export type InvestigationStage =
  | "PLANNING"
  | "EXPLORING"
  | "CLASSIFYING"
  | "INVESTIGATING"
  | "CRITIQUING"
  | "VERIFYING"
  | "AWAITING_APPROVAL"
  | "GENERATING_FIXES"
  | "PUBLISHING"
  | "COMPLETED";

export interface InvestigationProgress {
  /** The step that runs now, or runs next. */
  stage: InvestigationStage;
  iteration: number;
  changedFiles: InvestigatedFile[];
  riskCategories: RiskAssessment[];
  exploredFiles: { filePath: string; language: string | null; lines: number }[];
  relatedTests: string[];
}

export interface InvestigationTask {
  id: string;
  taskDescription: string;
  reason: string;
  filePath: string;
  symbol: string | null;
  riskCategory: RiskCategory;
  priority: Priority;
  status: "PENDING" | "EXPLORED" | "COMPLETED" | "DISMISSED" | "SKIPPED";
  iteration: number;
  createdAt: string;
}

export interface HistoryEntry {
  sequence: number;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface Investigation {
  reviewId: string;
  status: ReviewStatus;
  /** Null until the first step is done. */
  progress: InvestigationProgress | null;
  maxIterations: number;
  tasks: InvestigationTask[];
  /** Oldest first. */
  history: HistoryEntry[];
  findings: { candidates: number; accepted: number; rejected: number };
  tokenUsage: { inputTokens: number; outputTokens: number; totalTokens: number };
}

export interface AgentLog {
  id: string;
  agentName: string;
  inputSummary: string;
  outputSummary: string;
  /** Milliseconds. */
  executionTime: number;
  inputTokens: number;
  outputTokens: number;
  /** Null when the step did not ask Gemini. */
  model: string | null;
  status: "SUCCEEDED" | "FAILED";
  createdAt: string;
}
