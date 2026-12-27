"use client";

import Link from "next/link";
import { BarList } from "@/components/charts/bar-list";
import { ChartCard } from "@/components/charts/chart-card";
import { MetricTile } from "@/components/shared/metric-tile";
import { QueryData } from "@/components/shared/query-view";
import { useFalsePositives } from "@/hooks/use-analytics";
import { formatCount, plural } from "@/lib/format";
import { formatPercent, humanize } from "@/lib/metrics";
import { CATEGORY } from "@/lib/review-labels";
import type { AnalyticsQuery } from "@/services/analytics.service";

const REASONS: Record<string, string> = {
  EXCLUDED_BY_PERSON: "Removed by a person",
  NOT_INTRODUCED_BY_PR: "Not caused by the pull request",
  EVIDENCE_NOT_FOUND: "Quoted code does not exist",
  INVALID_LINES: "Lines do not fit",
};

export function FalsePositivesPanel({ query }: { query: AnalyticsQuery }) {
  return (
    <QueryData query={useFalsePositives(query)}>
      {({ accepted, rejectedByCritic, rejectedByPeople, dismissalRate, reviewsRejected, reasons, categories }) => (
        <div className="grid gap-4">
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricTile label="Accepted findings" value={formatCount(accepted)} />
            <MetricTile label="Stopped by the critic" value={formatCount(rejectedByCritic)} hint="Before anyone saw them" />
            <MetricTile
              label="Removed by people"
              value={formatCount(rejectedByPeople)}
              hint={reviewsRejected > 0 ? `${plural(reviewsRejected, "review")} rejected as a whole` : "While they approved a review"}
            />
            <MetricTile label="Share removed by people" value={formatPercent(dismissalRate)} muted={dismissalRate === null} hint="Of the findings that people saw" />
          </dl>
          <p className="max-w-prose text-sm text-muted-foreground">
            These numbers come from real use, where nobody knows every bug. The false positive rate is measured with the{" "}
            <Link href="/evaluations" className="underline underline-offset-2">
              benchmark
            </Link>
            .
          </p>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <ChartCard
              title="Why findings were rejected"
              empty={reasons.length === 0 && "No finding was rejected in this period."}
              table={{
                columns: ["Reason", "Findings"],
                rows: reasons.map(({ reason, count }) => ({ key: reason, cells: [REASONS[reason] ?? humanize(reason), formatCount(count)] })),
              }}
            >
              <BarList items={reasons.map(({ reason, count }) => ({ key: reason, label: REASONS[reason] ?? humanize(reason), value: count, text: formatCount(count) }))} />
            </ChartCard>
            <ChartCard
              title="Rejected share by category"
              empty={categories.length === 0 && "No findings in this period."}
              table={{
                columns: ["Category", "Accepted", "Rejected"],
                rows: categories.map(({ category, ...counts }) => ({ key: category, cells: [CATEGORY[category], formatCount(counts.accepted), formatCount(counts.rejected)] })),
              }}
            >
              <BarList
                max={1}
                items={categories.map(({ category, rejected, accepted: kept }) => {
                  const share = rejected / (rejected + kept);
                  return { key: category, label: CATEGORY[category], note: `${rejected} of ${rejected + kept}`, value: share, text: formatPercent(share) };
                })}
              />
            </ChartCard>
          </div>
        </div>
      )}
    </QueryData>
  );
}
