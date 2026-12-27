import { getData, getPage, postData } from "@/lib/api";
import type { Benchmark, BugGroup, EvaluationDetail, EvaluationEngine, EvaluationResult, EvaluationRun } from "@/types/analytics";

export interface RunEvaluation {
  engine: EvaluationEngine;
  /** Empty for the whole benchmark. */
  groups: BugGroup[];
  useJudge: boolean;
}

export interface EvaluationResultQuery {
  page: number;
  pageSize: number;
  group?: BugGroup;
  passed?: boolean;
}

export const evaluationsService = {
  dataset: () => getData<Benchmark>("/evaluations/dataset"),
  list: (params: { page: number; pageSize: number }) => getPage<EvaluationRun>("/evaluations", { params }),
  get: (id: string) => getData<EvaluationDetail>(`/evaluations/${id}`),
  results: (id: string, params: EvaluationResultQuery) =>
    getPage<EvaluationResult>(`/evaluations/${id}/results`, { params: { ...params, sortOrder: "asc" } }),
  run: (body: RunEvaluation) => postData<EvaluationRun>("/evaluations/run", body),
  cancel: (id: string) => postData<EvaluationDetail>(`/evaluations/${id}/cancel`),
};
