"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositoriesService, type RepositoryQuery } from "@/services/repositories.service";

export function useRepositories(query: RepositoryQuery) {
  return useQuery({
    queryKey: ["repositories", query],
    queryFn: () => repositoriesService.list(query),
    placeholderData: keepPreviousData,
  });
}

export function useSetRepositoryConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, connect }: { id: string; connect: boolean }) => {
      if (connect) await repositoriesService.reconnect(id);
      else await repositoriesService.disconnect(id);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["repositories"] }),
  });
}
