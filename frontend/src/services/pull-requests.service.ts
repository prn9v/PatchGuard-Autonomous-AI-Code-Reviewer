import { getData, getPage, postData } from "@/lib/api";
import type {
  ImportResult,
  PullRequest,
  PullRequestDetail,
  PullRequestFile,
  PullRequestStatus,
  ReviewStatus,
  SortOrder,
} from "@/types/api";

export interface PullRequestQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  repositoryId?: string;
  status?: PullRequestStatus;
  reviewStatus?: ReviewStatus;
  sortBy?: "updatedAt" | "createdAt" | "prNumber" | "title";
  sortOrder?: SortOrder;
}

export const pullRequestsService = {
  /** Reads open pull requests from GitHub, without waiting for a webhook. */
  import: () => postData<ImportResult>("/pull-requests/import"),
  list: (params: PullRequestQuery) => getPage<PullRequest>("/pull-requests", { params }),
  get: (id: string) => getData<PullRequestDetail>(`/pull-requests/${encodeURIComponent(id)}`),
  files: (id: string, params: { page: number; pageSize: number }) =>
    getPage<PullRequestFile>(`/pull-requests/${encodeURIComponent(id)}/files`, { params }),
};
