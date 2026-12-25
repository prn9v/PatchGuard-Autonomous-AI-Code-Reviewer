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
