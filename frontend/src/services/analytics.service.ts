import { getData, getPage } from "@/lib/api";
import type {
  AccuracyAnalytics,
  EvaluationEngine,
  FalsePositives,
  Latency,
  Overview,
  ReviewHistoryItem,
  SystemState,
  TokenUsage,
} from "@/types/analytics";
import type { ReviewStatus } from "@/types/api";

export interface AnalyticsQuery {
  from: string;
  repositoryId?: string;
}

export interface ReviewHistoryQuery extends AnalyticsQuery {
  page: number;
  pageSize: number;
  status?: ReviewStatus;
}

export const analyticsService = {
  overview: (params: AnalyticsQuery) => getData<Overview>("/analytics/overview", { params }),
  accuracy: (params: { from: string; engine: EvaluationEngine }) => getData<AccuracyAnalytics>("/analytics/accuracy", { params }),
  falsePositives: (params: AnalyticsQuery) => getData<FalsePositives>("/analytics/false-positives", { params }),
  latency: (params: AnalyticsQuery) => getData<Latency>("/analytics/latency", { params }),
  tokenUsage: (params: AnalyticsQuery) => getData<TokenUsage>("/analytics/token-usage", { params }),
  reviewHistory: (params: ReviewHistoryQuery) => getPage<ReviewHistoryItem>("/analytics/review-history", { params }),
  system: () => getData<SystemState>("/analytics/system"),
};
