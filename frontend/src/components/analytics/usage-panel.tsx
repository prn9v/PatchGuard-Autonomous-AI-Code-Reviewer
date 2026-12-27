"use client";

import { BarList } from "@/components/charts/bar-list";
import { ChartCard } from "@/components/charts/chart-card";
import { type Series, TimeChart } from "@/components/charts/time-chart";
import { MetricTile } from "@/components/shared/metric-tile";
import { QueryData } from "@/components/shared/query-view";
import { useTokenUsage } from "@/hooks/use-analytics";
import { formatCount, plural } from "@/lib/format";
import { formatCompact, formatCost, formatDay, NOT_MEASURED } from "@/lib/metrics";
import type { AnalyticsQuery } from "@/services/analytics.service";

const TOKENS: Series[] = [
  { key: "inputTokens", label: "Input tokens" },
  { key: "outputTokens", label: "Output tokens" },
];
const average = (value: number | null) => (value === null ? NOT_MEASURED : formatCompact(value));

export function UsagePanel({ query }: { query: AnalyticsQuery }) {
  return (
    <QueryData query={useTokenUsage(query)}>
      {({ requests, reviews, inputTokens, outputTokens, estimatedCost, averageInputTokens, averageOutputTokens, averageCost, days, agents, models, evaluations }) => {
        const nothing = requests === 0 && "No review used Gemini in this period.";
        const priced = estimatedCost !== null;
        return (
          <div className="grid gap-4">
            <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <MetricTile label="Estimated cost" value={formatCost(estimatedCost)} muted={!priced} hint={priced ? "At Gemini's list price, without free quota" : "Set GEMINI_INPUT_PRICE and GEMINI_OUTPUT_PRICE"} />
              <MetricTile
                label="Cost for each review"
                value={reviews === 0 ? NOT_MEASURED : formatCost(averageCost)}
                muted={averageCost === null}
                hint={plural(reviews, "review")}
              />
              <MetricTile label="Input for each review" value={average(averageInputTokens)} muted={averageInputTokens === null} hint="Tokens" />
              <MetricTile label="Output for each review" value={average(averageOutputTokens)} muted={averageOutputTokens === null} hint="Tokens, with thinking" />
            </dl>
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <ChartCard
                title="Tokens"
                description={`${formatCompact(inputTokens + outputTokens)} in ${plural(requests, "request")}, by day of the review.`}
                empty={nothing}
                table={{
                  columns: ["Day", "Requests", "Input tokens", "Output tokens"],
                  rows: days
                    .filter((day) => day.requests > 0)
                    .map((day) => ({
                      key: day.day,
                      cells: [formatDay(day.day), formatCount(day.requests), formatCount(day.inputTokens), formatCount(day.outputTokens)],
                    })),
                }}
              >
                <TimeChart kind="bar" label="Tokens by day" data={days} x="day" series={TOKENS} formatX={formatDay} formatY={formatCompact} />
              </ChartCard>
              <ChartCard
                title="Estimated cost"
                description="By day of the review."
                empty={nothing || (!priced && days.every((day) => !day.estimatedCost) && "The price of the model is not known.")}
                table={{
                  columns: ["Day", "Estimated cost"],
                  rows: days.filter((day) => day.requests > 0).map((day) => ({ key: day.day, cells: [formatDay(day.day), formatCost(day.estimatedCost)] })),
                }}
              >
                <TimeChart
                  kind="bar"
                  label="Estimated cost by day"
                  data={days}
                  x="day"
                  series={[{ key: "estimatedCost", label: "Estimated cost" }]}
                  formatX={formatDay}
                  formatY={formatCost}
                />
              </ChartCard>
              {[
                { title: "Tokens of each agent", name: "Agent", items: agents },
                { title: "Tokens of each model", name: "Model", items: models },
              ].map(({ title, name, items }) => (
                <ChartCard
                  key={title}
                  title={title}
                  empty={nothing}
                  table={{
                    columns: [name, "Requests", "Input", "Output", "Cost"],
                    rows: items.map((item) => ({
                      key: item.name,
                      cells: [item.name, formatCount(item.requests), formatCount(item.inputTokens), formatCount(item.outputTokens), formatCost(item.estimatedCost)],
                    })),
                  }}
                >
                  <BarList
                    items={items.map((item) => {
                      const value = item.inputTokens + item.outputTokens;
                      return { key: item.name, label: item.name, value, text: formatCompact(value) };
                    })}
                  />
                </ChartCard>
              ))}
            </div>
            {evaluations.requests > 0 && (
              <p className="text-sm text-muted-foreground">
                Benchmark runs used another {formatCompact(evaluations.inputTokens + evaluations.outputTokens)} tokens ({formatCost(evaluations.estimatedCost)}). They
                are not part of these numbers.
              </p>
            )}
          </div>
        );
      }}
    </QueryData>
  );
}
