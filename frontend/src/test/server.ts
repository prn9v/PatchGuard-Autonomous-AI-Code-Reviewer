import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { PullRequest, Repository } from "@/types/api";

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

export const repositoriesHandler = http.get(`${API}/repositories`, () =>
  HttpResponse.json(pageOf([repository])),
);
