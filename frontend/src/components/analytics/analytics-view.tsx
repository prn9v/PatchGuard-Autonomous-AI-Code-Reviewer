"use client";

import { AccuracyPanel } from "@/components/analytics/accuracy-panel";
import { FalsePositivesPanel } from "@/components/analytics/false-positives-panel";
import { HistoryPanel } from "@/components/analytics/history-panel";
import { OverviewTiles } from "@/components/analytics/overview-tiles";
import { PerformancePanel } from "@/components/analytics/performance-panel";
import { SystemPanel } from "@/components/analytics/system-panel";
import { UsagePanel } from "@/components/analytics/usage-panel";
import { FilterSelect } from "@/components/shared/filter-select";
import { PageHeader } from "@/components/shared/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentUser } from "@/hooks/use-auth";
import { oneOf, useListParams } from "@/hooks/use-list-params";
import { useRepositories } from "@/hooks/use-repositories";
import { PERIODS, startOfPeriod } from "@/lib/metrics";

const TABS = ["performance", "usage", "accuracy", "false-positives", "history", "system"] as const;
const DEFAULT_PERIOD = "30";

export function AnalyticsView() {
  const { searchParams, setParams } = useListParams();
  const { data: user } = useCurrentUser();
  const isAdmin = user?.role === "ADMIN";
  const repositories = useRepositories({ pageSize: 100, sortBy: "fullName", sortOrder: "asc" });
  const period = oneOf(searchParams.get("period"), PERIODS) ?? DEFAULT_PERIOD;
  const repositoryId = searchParams.get("repository") ?? undefined;
  const requested = oneOf(searchParams.get("tab"), TABS) ?? "performance";
  const tab = requested === "system" && !isAdmin ? "performance" : requested;
  const query = { from: startOfPeriod(period), repositoryId };

  return (
    <div className="arrive grid grid-cols-1 gap-6">
      <PageHeader title="Analytics" description="Computed from your stored reviews and benchmark runs. Days are counted in UTC." />
      <div className="flex flex-wrap items-center gap-2">
        <Select value={period} onValueChange={(value) => setParams({ period: value === DEFAULT_PERIOD ? undefined : value })}>
          <SelectTrigger aria-label="Period" className="min-w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODS.map((days) => (
              <SelectItem key={days} value={days}>
                Last {days} days
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FilterSelect
          label="Repository"
          allLabel="All repositories"
          value={repositoryId}
          options={(repositories.data?.data ?? []).map(({ id, fullName }) => ({ value: id, label: fullName }))}
          onChange={(repository) => setParams({ repository })}
        />
      </div>
      <OverviewTiles query={query} />
      <Tabs value={tab} onValueChange={(value) => setParams({ tab: value === "performance" ? undefined : value })}>
        <TabsList aria-label="Analytics">
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="usage">Tokens and cost</TabsTrigger>
          <TabsTrigger value="accuracy">Accuracy</TabsTrigger>
          <TabsTrigger value="false-positives">Rejected findings</TabsTrigger>
          <TabsTrigger value="history">Review history</TabsTrigger>
          {isAdmin && <TabsTrigger value="system">System</TabsTrigger>}
        </TabsList>
        <TabsContent value="performance">
          <PerformancePanel query={query} />
        </TabsContent>
        <TabsContent value="usage">
          <UsagePanel query={query} />
        </TabsContent>
        <TabsContent value="accuracy">
          <AccuracyPanel from={query.from} />
        </TabsContent>
        <TabsContent value="false-positives">
          <FalsePositivesPanel query={query} />
        </TabsContent>
        <TabsContent value="history">
          <HistoryPanel query={query} />
        </TabsContent>
        <TabsContent value="system">
          <SystemPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
