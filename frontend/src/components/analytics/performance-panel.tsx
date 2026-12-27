"use client";

import { BarList } from "@/components/charts/bar-list";
import { ChartCard } from "@/components/charts/chart-card";
import { type Series, TimeChart } from "@/components/charts/time-chart";
import { MetricTile } from "@/components/shared/metric-tile";
import { QueryData } from "@/components/shared/query-view";
import { useLatency } from "@/hooks/use-analytics";
import { formatCount, formatDuration, plural } from "@/lib/format";
import { formatDay, formatPercent, formatTime } from "@/lib/metrics";
import type { AnalyticsQuery } from "@/services/analytics.service";

const SERIES: Series[] = [
  { key: "average", label: "Average" },
  { key: "p50", label: "Median (P50)" },
  { key: "p95", label: "P95" },
];

export function PerformancePanel({ query }: { query: AnalyticsQuery }) {
  return (
    <QueryData query={useLatency(query)}>
      {({ reviews, average, p50, p95, agentFailureRate, days, agents, sandbox }) => (
        <div className="grid gap-4">
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricTile label="Median review time" value={formatTime(p50)} muted={p50 === null} hint={`Average ${formatTime(average).toLowerCase()}`} />
            <MetricTile label="P95 review time" value={formatTime(p95)} muted={p95 === null} hint="95 of 100 reviews are faster" />
            <MetricTile label="Agent failure rate" value={formatPercent(agentFailureRate)} muted={agentFailureRate === null} hint="Steps that failed, also when a retry helped" />
            <MetricTile
              label="Sandbox runs that worked"
              value={formatPercent(sandbox.successRate)}
              muted={sandbox.successRate === null}
              hint={`${plural(sandbox.runs, "run")}, ${formatDuration(sandbox.total)} in total`}
            />
          </dl>
          <ChartCard
            title="Review time"
            description="From the start until PatchGuard asked a person or finished, by day of the start."
            empty={reviews === 0 && "No review finished in this period."}
            table={{
              columns: ["Day", "Reviews", ...SERIES.map(({ label }) => label)],
              rows: days
                .filter((day) => day.reviews > 0)
                .map((day) => ({
                  key: day.day,
                  cells: [formatDay(day.day), formatCount(day.reviews), formatTime(day.average), formatTime(day.p50), formatTime(day.p95)],
                })),
            }}
          >
            <TimeChart kind="line" label="Review time by day" data={days} x="day" series={SERIES} formatX={formatDay} formatY={formatDuration} />
          </ChartCard>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <ChartCard
              title="Average time of each agent"
              description="For one step. An agent can run several times in a review."
              empty={agents.length === 0 && "No agent ran in this period."}
              table={{
                columns: ["Agent", "Steps", "Failed", "Average", "P95"],
                rows: agents.map((agent) => ({
                  key: agent.agentName,
                  cells: [agent.agentName, formatCount(agent.steps), formatCount(agent.failures), formatDuration(agent.average), formatDuration(agent.p95)],
                })),
              }}
            >
              <BarList items={agents.map(({ agentName, average: value }) => ({ key: agentName, label: agentName, value, text: formatDuration(value) }))} />
            </ChartCard>
            <ChartCard
              title="Sandbox time"
              description="For one run of a project's tests. Failing tests are a result, not a failure of the sandbox."
              empty={sandbox.runs === 0 && "The sandbox did not run in this period."}
              table={{
                columns: ["Measure", "Time"],
                rows: [
                  { key: "average", cells: ["Average", formatTime(sandbox.average)] },
                  { key: "p95", cells: ["P95", formatTime(sandbox.p95)] },
                ],
              }}
            >
              <BarList
                items={[
                  { key: "average", label: "Average", value: sandbox.average, text: formatTime(sandbox.average) },
                  { key: "p95", label: "P95", value: sandbox.p95, text: formatTime(sandbox.p95) },
                ]}
              />
            </ChartCard>
          </div>
        </div>
      )}
    </QueryData>
  );
}
