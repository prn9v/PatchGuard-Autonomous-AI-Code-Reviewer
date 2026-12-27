import type { BadgeVariant } from "@/components/ui/badge";
import type { BugGroup, EvaluationEngine, EvaluationStatus } from "@/types/analytics";
import { formatDuration } from "@/lib/format";

export const NOT_MEASURED = "Not measured";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export const formatCompact = (value: number): string => (Math.abs(value) < 10_000 ? value.toLocaleString("en", { maximumFractionDigits: 0 }) : compact.format(value));

/** From 0 to 1. */
export const formatPercent = (value: number | null): string =>
  value === null ? NOT_MEASURED : `${(value * 100).toLocaleString("en", { maximumFractionDigits: 1 })}%`;

export const formatTime = (value: number | null): string => (value === null ? NOT_MEASURED : formatDuration(value));

export function formatCost(value: number | null): string {
  if (value === null) return "Price unknown";
  if (value > 0 && value < 0.0001) return "< $0.0001";
  return value.toLocaleString("en", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: value === 0 || value >= 1 ? 2 : 4,
  });
}

const dayFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
/** Days are counted in UTC. */
export const formatDay = (day: string): string => dayFormat.format(new Date(day));

/** `BROKEN_ACCESS_CONTROL` becomes `Broken access control`. */
export const humanize = (value: string): string => {
  const text = value.toLowerCase().replaceAll("_", " ");
  return (text.charAt(0).toUpperCase() + text.slice(1)).replace(/\b(sql|api|pr)\b/gi, (word) => word.toUpperCase());
};

const LANGUAGE: Record<string, string> = { typescript: "TypeScript", javascript: "JavaScript", python: "Python", java: "Java" };
export const formatLanguage = (language: string): string => LANGUAGE[language] ?? language;

export const ENGINE: Record<EvaluationEngine, { label: string; hint: string }> = {
  GEMINI: { label: "Gemini agents", hint: "The agents that review your pull requests." },
  STATIC_RULES: { label: "Static rules", hint: "Free comparison without AI. It is not how PatchGuard reviews." },
};

export const GROUP: Record<BugGroup, string> = {
  SECURITY: "Security",
  LOGIC: "Logic",
  REGRESSION: "Regression",
  CONCURRENCY: "Concurrency",
  CLEAN: "Correct pull requests",
};

export const EVALUATION_STATUS: Record<EvaluationStatus, { label: string; variant: BadgeVariant }> = {
  PENDING: { label: "Waiting", variant: "warning" },
  RUNNING: { label: "Running", variant: "info" },
  COMPLETED: { label: "Completed", variant: "success" },
  FAILED: { label: "Failed", variant: "destructive" },
  CANCELLED: { label: "Cancelled", variant: "neutral" },
};

export const PERIODS = ["7", "30", "90", "365"] as const;
export type PeriodDays = (typeof PERIODS)[number];

/** The first moment (UTC) of the period that ends today, so that the first day is complete. */
export function startOfPeriod(days: PeriodDays, now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - Number(days) + 1)).toISOString();
}
