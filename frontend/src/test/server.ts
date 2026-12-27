import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { Finding, Investigation, PullRequest, Repository, Review } from "@/types/api";

export const server = setupServer();

export const API = "http://localhost:3000/api";

export const pageOf = <T>(data: T[], total = data.length) => ({
  data,
  meta: { page: 1, pageSize: 20, total, totalPages: Math.ceil(total / 20) },
});

export const failure = (statusCode: number, message: string, details?: unknown) =>
  HttpResponse.json({ error: { statusCode, code: "ERROR", message, details } }, { status: statusCode });

export const repository: Repository = {
  id: "repo-1",
  githubRepoId: "71",
  name: "api",
  fullName: "acme/api",
  owner: "acme",
  defaultBranch: "main",
  isActive: true,
  connectionStatus: "CONNECTED",
  pullRequestCount: 2,
  lastActivityAt: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

export const pullRequest: PullRequest = {
  id: "pr-1",
  prNumber: 7,
  title: "Add role check",
  author: "octo-dev",
  authorAvatarUrl: null,
  htmlUrl: "https://github.com/acme/api/pull/7",
  sourceBranch: "sec/roles",
  targetBranch: "main",
  status: "OPEN",
  reviewStatus: "PENDING",
  repository: { id: "repo-1", fullName: "acme/api" },
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

export const review: Review = {
  id: "rev-1",
  status: "COMPLETED",
  commitSha: "a".repeat(40),
  totalFindings: 1,
  summary: "1 finding: 1 high.",
  failureReason: null,
  startedAt: "2026-12-01T10:00:00.000Z",
  completedAt: "2026-12-01T10:01:30.000Z",
  createdAt: "2026-12-01T10:00:00.000Z",
  pullRequest: {
    id: "pr-1",
    prNumber: 7,
    title: "Add role check",
    repositoryId: "repo-1",
    repositoryFullName: "acme/api",
  },
};

export const finding: Finding = {
  id: "find-1",
  title: "SQL injection through the payment id",
  category: "SQL_INJECTION",
  severity: "HIGH",
  filePath: "src/payments.ts",
  lineNumber: 10,
  endLine: 12,
  description: "The id is put into the SQL text.",
  evidence: [
    { filePath: "src/payments.ts", startLine: 10, endLine: 10, quote: "WHERE id = '${id}'", source: "HEAD" },
  ],
  impact: "An attacker can change any payment.",
  suggestedFix: "Use a bound parameter.",
  confidence: 0.9,
  relatedSymbols: [],
  verificationStatus: "CONFIRMED",
  status: "ACCEPTED",
  rejectionReason: null,
  criticNotes: null,
  editedAt: null,
  verification: null,
  createdAt: "2026-12-01T10:01:00.000Z",
};

export const investigation: Investigation = {
  reviewId: "rev-1",
  status: "COMPLETED",
  progress: {
    stage: "COMPLETED",
    iteration: 1,
    changedFiles: [
      {
        filePath: "src/payments.ts",
        previousPath: null,
        status: "modified",
        language: "typescript",
        additions: 3,
        deletions: 1,
        routes: ["POST /payments/:id/pay"],
        skipReason: null,
      },
      {
        filePath: "README.md",
        previousPath: null,
        status: "modified",
        language: null,
        additions: 1,
        deletions: 0,
        routes: [],
        skipReason: "Not source code",
      },
    ],
    riskCategories: [
      { category: "PAYMENTS", level: "HIGH", files: ["src/payments.ts"], reasons: ["Changes a payment"] },
    ],
    exploredFiles: [{ filePath: "src/gateway.ts", language: "typescript", lines: 40 }],
    relatedTests: [],
  },
  maxIterations: 3,
  tasks: [
    {
      id: "task-1",
      taskDescription: "A payment can be charged twice",
      reason: "The status check was removed",
      filePath: "src/payments.ts",
      symbol: "PaymentService.pay",
      riskCategory: "PAYMENTS",
      priority: "HIGH",
      status: "COMPLETED",
      iteration: 1,
      createdAt: "2026-12-01T10:00:10.000Z",
    },
  ],
  history: [],
  findings: { candidates: 0, accepted: 1, rejected: 1 },
  tokenUsage: { inputTokens: 12000, outputTokens: 345, totalTokens: 12345 },
};

export const repositoriesHandler = http.get(`${API}/repositories`, () =>
  HttpResponse.json(pageOf([repository])),
);
