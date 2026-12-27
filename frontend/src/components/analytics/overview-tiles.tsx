"use client";

import Link from "next/link";
import { MetricGrid, MetricTile } from "@/components/shared/metric-tile";
import { ErrorState } from "@/components/shared/states";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useOverview } from "@/hooks/use-analytics";
import { formatCount, plural } from "@/lib/format";
import { formatPercent, formatTime } from "@/lib/metrics";
import type { AnalyticsQuery } from "@/services/analytics.service";

export function OverviewTiles({ query }: { query: AnalyticsQuery }) {
  const { data, isError, error, refetch } = useOverview(query);
  if (!data) {
    if (isError) {
      return (
        <Card>
          <ErrorState error={error} onRetry={() => void refetch()} />
        </Card>
      );
    }
    return (
      <div role="status" className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <span className="sr-only">Loading the overview</span>
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-28" />
        ))}
      </div>
    );
  }
  const { benchmark, reviewsFailed } = data;
  return (
    <MetricGrid>
      <MetricTile
        label="Pull requests reviewed"
        value={formatCount(data.pullRequestsReviewed)}
        hint={reviewsFailed > 0 ? `${plural(reviewsFailed, "review")} failed` : undefined}
      />
      <MetricTile label="Findings" value={formatCount(data.findings)} hint="Accepted by the critic and by people" />
      <MetricTile label="Critical vulnerabilities" value={formatCount(data.criticalVulnerabilities)} />
      <MetricTile label="Verified findings" value={formatCount(data.verifiedFindings)} hint="Confirmed by a test in the sandbox" />
      <MetricTile
        label="False positive rate"
        value={formatPercent(benchmark?.falsePositiveRate ?? null)}
        muted={benchmark?.falsePositiveRate == null}
        hint={
          benchmark ? (
            <>
              <Link href={`/evaluations/${benchmark.evaluationId}`} className="underline underline-offset-2">
                Last benchmark
              </Link>{" "}
              with {benchmark.model}
            </>
          ) : (
            <>
              Needs a{" "}
              <Link href="/evaluations" className="underline underline-offset-2">
                benchmark run
              </Link>{" "}
              with Gemini
            </>
          )
        }
      />
      <MetricTile
        label="Average review time"
        value={formatTime(data.averageReviewTime)}
        muted={data.averageReviewTime === null}
        hint="Without waiting for people"
      />
    </MetricGrid>
  );
}
