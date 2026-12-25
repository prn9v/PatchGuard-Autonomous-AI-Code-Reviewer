import { getData, getPage, postData } from "@/lib/api";
import type {
  AgentLog,
  Finding,
  FindingCategory,
  FindingStatus,
  Investigation,
  Review,
  ReviewStatus,
  Severity,
} from "@/types/api";

export interface ReviewQuery {
  page?: number;
  pageSize?: number;
  status?: ReviewStatus;
}

export interface FindingQuery {
  page?: number;
  pageSize?: number;
  status?: FindingStatus;
  severity?: Severity;
  category?: FindingCategory;
}

export const reviewsService = {
  list: (params: ReviewQuery) => getPage<Review>("/reviews", { params }),
  get: (id: string) => getData<Review>(`/reviews/${id}`),
  investigation: (id: string) => getData<Investigation>(`/reviews/${id}/investigation`),
  findings: (id: string, params: FindingQuery) => getPage<Finding>(`/reviews/${id}/findings`, { params }),
  logs: (id: string, params: { page: number; pageSize: number }) =>
    getPage<AgentLog>(`/reviews/${id}/logs`, { params: { ...params, sortOrder: "asc" } }),
  /** Continues a failed or cancelled review. `restart` discards the results of a finished one. */
  start: (pullRequestId: string, restart: boolean) =>
    postData<Review>(`/reviews/${pullRequestId}/start`, { restart }),
  cancel: (id: string) => postData<Review>(`/reviews/${id}/cancel`),
  streamUrl: (id: string) => `/api/reviews/${id}/stream`,
};
