/** The parts of GitHub's REST responses and webhook payloads that PatchGuard reads. */

export interface GithubAccount {
  id: number;
  login: string;
  type: string;
  avatar_url?: string;
}

export interface GithubInstallationResponse {
  id: number;
  account: GithubAccount;
  suspended_at: string | null;
}

export interface GithubRepositoryResponse {
  id: number;
  name: string;
  full_name: string;
  default_branch: string;
  owner: { login: string };
}

export interface GithubPullRequestResponse {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  merged: boolean;
  html_url: string;
  user: { login: string; avatar_url: string } | null;
  head: { ref: string; sha: string };
  base: { ref: string; sha: string; repo: GithubRepositoryResponse };
  additions: number;
  deletions: number;
  changed_files: number;
  commits: number;
  created_at: string;
  updated_at: string;
}

export interface GithubPullRequestFileResponse {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
}

export interface GithubTreeResponse {
  tree: { path: string; type: string; mode: string; size?: number }[];
  /** True when the repository is too large for GitHub to list completely. */
  truncated: boolean;
}

export interface GithubCommitResponse {
  sha: string;
  commit: {
    message: string;
    author: { name?: string; date?: string } | null;
    committer: { date?: string } | null;
  };
  author: { login: string } | null;
}

export interface GithubUserResponse {
  id: number;
  login: string;
  avatar_url: string;
}

/** One review of a pull request. */
export interface GithubReviewResponse {
  id: number;
  body: string | null;
  html_url: string;
  submitted_at?: string;
}

export interface GithubReviewComment {
  path: string;
  body: string;
  /** Last line of the comment in the new version of the file. */
  line: number;
  side: 'RIGHT';
  start_line?: number;
  start_side?: 'RIGHT';
}

export interface GithubReviewRequest {
  commit_id: string;
  body: string;
  /** Neither approves nor blocks the pull request. */
  event: 'COMMENT';
  comments: GithubReviewComment[];
}

export type GithubPermission = 'admin' | 'write' | 'read' | 'none';

/** One entry of the pull request list. */
export type GithubPullRequestSummary = Pick<GithubPullRequestResponse, 'number' | 'updated_at'>;
