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

export const REVIEW_STATUSES = ["PENDING", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"] as const;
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
  createdAt: string;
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
