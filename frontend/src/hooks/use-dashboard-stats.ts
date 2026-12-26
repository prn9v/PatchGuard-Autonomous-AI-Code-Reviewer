"use client";

import { usePullRequests } from "@/hooks/use-pull-requests";
import { useRepositories } from "@/hooks/use-repositories";
import { useReviews } from "@/hooks/use-reviews";

/** Counts come from the `total` of each list, so one row per request is enough. */
const COUNT_ONLY = { page: 1, pageSize: 1 };

export function useDashboardStats() {
  const repositories = useRepositories(COUNT_ONLY);
  const pullRequests = usePullRequests(COUNT_ONLY);
  const completed = useReviews({ ...COUNT_ONLY, status: "COMPLETED" });
  const pending = useReviews({ ...COUNT_ONLY, status: "PENDING" });
  const awaitingApproval = useReviews({ ...COUNT_ONLY, status: "AWAITING_APPROVAL" });
  return { repositories, pullRequests, completed, pending, awaitingApproval };
}
