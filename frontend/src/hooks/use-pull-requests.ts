"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { pullRequestsService, type PullRequestQuery } from "@/services/pull-requests.service";

/** Pull requests change through webhooks, so open pages look for news themselves. */
const REFRESH_MS = 30_000;

export function usePullRequests(query: PullRequestQuery) {
  return useQuery({
    queryKey: ["pull-requests", "list", query],
    queryFn: () => pullRequestsService.list(query),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
}

export function usePullRequest(id: string) {
  return useQuery({
    queryKey: ["pull-requests", "detail", id],
    queryFn: () => pullRequestsService.get(id),
    refetchInterval: REFRESH_MS,
  });
}

/** `commitSha` is part of the key so that a new push loads the new files. */
export function usePullRequestFiles(id: string, commitSha: string, page: number, pageSize: number) {
  return useQuery({
    queryKey: ["pull-requests", "files", id, commitSha, page, pageSize],
    queryFn: () => pullRequestsService.files(id, { page, pageSize }),
    placeholderData: keepPreviousData,
  });
}
