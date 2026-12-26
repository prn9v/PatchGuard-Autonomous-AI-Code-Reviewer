"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { currentUserKey } from "@/hooks/use-auth";
import { githubService } from "@/services/github.service";
import { pullRequestsService } from "@/services/pull-requests.service";

export function useGithubStatus() {
  return useQuery({ queryKey: ["github", "status"], queryFn: githubService.status });
}

/** Asks for fresh links on each click, because they expire after 15 minutes. */
export function useOpenGithub() {
  return useMutation({
    mutationFn: async (target: "installUrl" | "authorizeUrl") =>
      (await githubService.connectUrls())[target],
    onSuccess: (url) => window.location.assign(url),
  });
}

/**
 * GitHub's code works only once. As a query it is sent once per code, even when
 * React mounts the page twice in development.
 */
export function useCompleteGithubConnection(code: string | null, state: string | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["github", "connect", code, state],
    enabled: Boolean(code && state),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const connection = await githubService.connect(code ?? "", state ?? "");
      const refresh = () => {
        for (const queryKey of [["github", "status"], ["repositories"], ["pull-requests"], ["reviews"], currentUserKey]) {
          void queryClient.invalidateQueries({ queryKey });
        }
      };
      refresh();
      // Pull requests that are already open. The page does not wait, and the regular import covers a failure.
      void pullRequestsService.import().then(refresh, () => undefined);
      return connection;
    },
  });
}
