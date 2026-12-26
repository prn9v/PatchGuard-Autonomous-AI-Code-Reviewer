import { getData, getPage, postData } from "@/lib/api";
import type {
  AgentLog,
  ApprovalState,
  Finding,
  FindingCategory,
  FindingEdit,
  FindingStatus,
  Investigation,
  Publication,
  Review,
  ReviewStatus,
  Severity,
  SuggestedPatch,
  VerificationRun,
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

/** An answer to the open approval request. The server refuses it when that request is not open any more. */
export type Decision = { approvalId: string } & (
  | { action: "APPROVE" }
  | { action: "EDIT"; edits: FindingEdit[] }
  | { action: "REJECT"; note?: string }
  | { action: "REINVESTIGATE"; note: string; findingIds?: string[] }
  | { action: "PATCHES"; findingIds?: string[] }
);
const DECISION_PATH: Record<Decision["action"], string> = {
  APPROVE: "approval",
  EDIT: "approval",
  REJECT: "reject",
  REINVESTIGATE: "reinvestigate",
  PATCHES: "patches",
};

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
  verification: (id: string) => getData<VerificationRun[]>(`/reviews/${id}/verification`),
  approval: (id: string) => getData<ApprovalState>(`/reviews/${id}/approval`),
  publication: (id: string) => getData<Publication>(`/reviews/${id}/publication`),
  patches: (id: string) => getData<SuggestedPatch[]>(`/reviews/${id}/patches`),
  decide: (id: string, { action, ...body }: Decision) => postData<ApprovalState>(`/reviews/${id}/${DECISION_PATH[action]}`, {
    ...body,
    ...(action === "APPROVE" || action === "EDIT" ? { action } : {}),
  }),
  decidePatch: (id: string, patchId: string, action: "approve" | "reject") =>
    postData<SuggestedPatch>(`/reviews/${id}/patches/${patchId}/${action}`),
  streamUrl: (id: string) => `/api/reviews/${id}/stream`,
};
