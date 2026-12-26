"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type Decision, type FindingQuery, type ReviewQuery, reviewsService } from "@/services/reviews.service";
import type { ReviewStatus } from "@/types/api";

/** Catches changes that the live stream could not deliver. */
const ACTIVE_REFRESH_MS = 15_000;
const LOGS_PER_PAGE = 50;

export const isActive = (status: ReviewStatus | undefined): boolean => status === "PENDING" || status === "RUNNING";

export function useReviews(query: ReviewQuery) {
  return useQuery({
    queryKey: ["reviews", "list", query],
    queryFn: () => reviewsService.list(query),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
}

export function useReview(id: string) {
  return useQuery({
    queryKey: ["reviews", "detail", id],
    queryFn: () => reviewsService.get(id),
    refetchInterval: ({ state }) => (isActive(state.data?.status) ? ACTIVE_REFRESH_MS : false),
  });
}

export function useInvestigation(id: string) {
  return useQuery({
    queryKey: ["reviews", "detail", id, "investigation"],
    queryFn: () => reviewsService.investigation(id),
    refetchInterval: ({ state }) => (isActive(state.data?.status) ? ACTIVE_REFRESH_MS : false),
  });
}

/** `status` is part of the key so that the last findings are loaded when the review ends. */
export function useFindings(id: string, status: ReviewStatus, query: FindingQuery) {
  return useQuery({
    queryKey: ["reviews", "detail", id, "findings", status, query],
    queryFn: () => reviewsService.findings(id, query),
    placeholderData: keepPreviousData,
    refetchInterval: isActive(status) ? ACTIVE_REFRESH_MS : false,
  });
}

export function useAgentLogs(id: string, page: number) {
  return useQuery({
    queryKey: ["reviews", "detail", id, "logs", page],
    queryFn: () => reviewsService.logs(id, { page, pageSize: LOGS_PER_PAGE }),
    placeholderData: keepPreviousData,
  });
}

/** The live stream reloads these along with the review: they share its key. */
export function useVerification(id: string, status: ReviewStatus) {
  return useQuery({
    queryKey: ["reviews", "detail", id, "verification"],
    queryFn: () => reviewsService.verification(id),
    refetchInterval: isActive(status) ? ACTIVE_REFRESH_MS : false,
  });
}

export function useApproval(id: string) {
  return useQuery({ queryKey: ["reviews", "detail", id, "approval"], queryFn: () => reviewsService.approval(id) });
}

export function usePublication(id: string) {
  return useQuery({ queryKey: ["reviews", "detail", id, "publication"], queryFn: () => reviewsService.publication(id) });
}

export function usePatches(id: string) {
  return useQuery({ queryKey: ["reviews", "detail", id, "patches"], queryFn: () => reviewsService.patches(id) });
}

export function useDecision(id: string) {
  const refresh = useRefreshReviews();
  return useMutation({ mutationFn: (decision: Decision) => reviewsService.decide(id, decision), onSettled: refresh });
}

export function usePatchDecision(id: string) {
  const refresh = useRefreshReviews();
  return useMutation({
    mutationFn: ({ patchId, action }: { patchId: string; action: "approve" | "reject" }) =>
      reviewsService.decidePatch(id, patchId, action),
    onSettled: refresh,
  });
}

/** Also after an error: a refused action usually means that the page was out of date. */
function useRefreshReviews() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["reviews"] }),
      queryClient.invalidateQueries({ queryKey: ["pull-requests"] }),
    ]);
}

export function useStartReview() {
  const refresh = useRefreshReviews();
  return useMutation({
    mutationFn: ({ pullRequestId, restart }: { pullRequestId: string; restart: boolean }) =>
      reviewsService.start(pullRequestId, restart),
    onSettled: refresh,
  });
}

export function useCancelReview() {
  const refresh = useRefreshReviews();
  return useMutation({ mutationFn: reviewsService.cancel, onSettled: refresh });
}
