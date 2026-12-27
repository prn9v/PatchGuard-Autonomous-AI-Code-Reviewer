"use client";

import { FlaskConicalIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ChartCard } from "@/components/charts/chart-card";
import { type Series, TimeChart } from "@/components/charts/time-chart";
import { CategoryResults } from "@/components/evaluations/category-results";
import { MetricTile } from "@/components/shared/metric-tile";
import { QueryData } from "@/components/shared/query-view";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAccuracy } from "@/hooks/use-analytics";
import { formatDateTime } from "@/lib/format";
import { ENGINE, formatDay, formatPercent } from "@/lib/metrics";
import { EVALUATION_ENGINES, type EvaluationEngine } from "@/types/analytics";

const QUALITY: Series[] = [
  { key: "precision", label: "Precision" },
  { key: "recall", label: "Recall" },
  { key: "f1Score", label: "F1" },
];

export function AccuracyPanel({ from }: { from: string }) {
  const [engine, setEngine] = useState<EvaluationEngine>("GEMINI");
  const query = useAccuracy({ from, engine });
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Select value={engine} onValueChange={(value) => setEngine(value as EvaluationEngine)}>
          <SelectTrigger aria-label="Reviewer" className="min-w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EVALUATION_ENGINES.map((value) => (
              <SelectItem key={value} value={value}>
                {ENGINE[value].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-sm text-muted-foreground">{ENGINE[engine].hint}</p>
      </div>
      <QueryData query={query}>
        {({ latest, history, categories }) =>
          !latest ? (
            <Card>
              <EmptyState
                icon={FlaskConicalIcon}
                title="Accuracy was not measured yet"
                action={
                  <Button asChild variant="outline" size="sm">
                    <Link href="/evaluations">Evaluations</Link>
                  </Button>
                }
              >
                Precision and recall come from pull requests whose bugs are known. Run the whole benchmark with {ENGINE[engine].label.toLowerCase()} to see them.
              </EmptyState>
            </Card>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <MetricTile label="Precision" value={formatPercent(latest.precision)} muted={latest.precision === null} hint="Findings that were real bugs" />
                <MetricTile label="Recall" value={formatPercent(latest.recall)} muted={latest.recall === null} hint="Bugs that were found" />
                <MetricTile label="F1" value={formatPercent(latest.f1Score)} muted={latest.f1Score === null} hint="Balance of both" />
                <MetricTile
                  label="False positive rate"
                  value={formatPercent(latest.falsePositiveRate)}
                  muted={latest.falsePositiveRate === null}
                  hint="Correct pull requests with a finding"
                />
              </dl>
              <p className="text-sm text-muted-foreground">
                From the{" "}
                <Link href={`/evaluations/${latest.evaluationId}`} className="underline underline-offset-2">
                  run of {formatDateTime(latest.completedAt)}
                </Link>{" "}
                on {latest.totalFixtures} pull requests{latest.model && ` with ${latest.model}`}. The benchmark is small, so a few pull requests more or less change these numbers
                noticeably.
              </p>
              <div className="grid items-start gap-4 lg:grid-cols-2">
                {[
                  { title: "Precision, recall and F1", series: QUALITY },
                  { title: "False positive rate", series: [{ key: "falsePositiveRate", label: "False positive rate" }] },
                ].map(({ title, series }) => (
                  <ChartCard
                    key={title}
                    title={title}
                    description="Of each run of the whole benchmark in the period."
                    empty={history.length === 0 && "No run in this period."}
                    table={{
                      columns: ["Run", ...series.map(({ label }) => label)],
                      rows: history.map((run) => ({
                        key: run.evaluationId,
                        cells: [formatDateTime(run.completedAt), ...series.map(({ key }) => formatPercent(run[key as "precision"]))],
                      })),
                    }}
                  >
                    <TimeChart
                      kind="line"
                      label={`${title} over time`}
                      data={history.map(({ completedAt, precision, recall, f1Score, falsePositiveRate }) => ({ completedAt, precision, recall, f1Score, falsePositiveRate }))}
                      x="completedAt"
                      series={series}
                      formatX={formatDay}
                      formatY={formatPercent}
                      domain={[0, 1]}
                    />
                  </ChartCard>
                ))}
              </div>
              <CategoryResults categories={categories} />
            </>
          )
        }
      </QueryData>
    </div>
  );
}
