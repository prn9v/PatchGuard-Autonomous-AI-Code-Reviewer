"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type AnalyticsQuery, analyticsService, type ReviewHistoryQuery } from "@/services/analytics.service";
import type { EvaluationEngine } from "@/types/analytics";

const REFRESH_MS = 60_000;
const options = { placeholderData: keepPreviousData, refetchInterval: REFRESH_MS } as const;

export const useOverview = (query: AnalyticsQuery) =>
  useQuery({ queryKey: ["analytics", "overview", query], queryFn: () => analyticsService.overview(query), ...options });

export const useAccuracy = (query: { from: string; engine: EvaluationEngine }) =>
  useQuery({ queryKey: ["analytics", "accuracy", query], queryFn: () => analyticsService.accuracy(query), ...options });

export const useFalsePositives = (query: AnalyticsQuery) =>
  useQuery({ queryKey: ["analytics", "false-positives", query], queryFn: () => analyticsService.falsePositives(query), ...options });

export const useLatency = (query: AnalyticsQuery) =>
  useQuery({ queryKey: ["analytics", "latency", query], queryFn: () => analyticsService.latency(query), ...options });

export const useTokenUsage = (query: AnalyticsQuery) =>
  useQuery({ queryKey: ["analytics", "token-usage", query], queryFn: () => analyticsService.tokenUsage(query), ...options });

export const useReviewHistory = (query: ReviewHistoryQuery) =>
  useQuery({ queryKey: ["analytics", "review-history", query], queryFn: () => analyticsService.reviewHistory(query), ...options });

export const useSystemState = () =>
  useQuery({ queryKey: ["analytics", "system"], queryFn: analyticsService.system, refetchInterval: 15_000 });
