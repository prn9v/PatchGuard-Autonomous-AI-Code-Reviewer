"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type EvaluationResultQuery, evaluationsService } from "@/services/evaluations.service";
import type { EvaluationStatus } from "@/types/analytics";

const ACTIVE_REFRESH_MS = 3_000;

export const isRunning = (status: EvaluationStatus | undefined): boolean => status === "PENDING" || status === "RUNNING";

export function useBenchmark() {
  return useQuery({ queryKey: ["evaluations", "dataset"], queryFn: evaluationsService.dataset, staleTime: 5 * 60_000 });
}

export function useEvaluations(query: { page: number; pageSize: number }) {
  return useQuery({
    queryKey: ["evaluations", "list", query],
    queryFn: () => evaluationsService.list(query),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => (state.data?.data.some(({ status }) => isRunning(status)) ? ACTIVE_REFRESH_MS : 60_000),
  });
}

export function useEvaluation(id: string) {
  return useQuery({
    queryKey: ["evaluations", "detail", id],
    queryFn: () => evaluationsService.get(id),
    refetchInterval: ({ state }) => (isRunning(state.data?.status) ? ACTIVE_REFRESH_MS : false),
  });
}

/** `completed` is part of the key, so that new results appear while the evaluation runs. */
export function useEvaluationResults(id: string, completed: number, query: EvaluationResultQuery) {
  return useQuery({
    queryKey: ["evaluations", "results", id, completed, query],
    queryFn: () => evaluationsService.results(id, query),
    placeholderData: keepPreviousData,
  });
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["evaluations"] }),
      queryClient.invalidateQueries({ queryKey: ["analytics"] }),
    ]);
}

export function useRunEvaluation() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: evaluationsService.run, onSettled: refresh });
}

export function useCancelEvaluation() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: evaluationsService.cancel, onSettled: refresh });
}
