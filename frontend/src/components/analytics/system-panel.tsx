"use client";

import { DataTable } from "@/components/charts/chart-card";
import { QueryData } from "@/components/shared/query-view";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSystemState } from "@/hooks/use-analytics";
import { formatCount } from "@/lib/format";

const QUEUES: Record<string, string> = {
  "github-webhooks": "GitHub webhooks",
  "ai-reviews": "Reviews",
  "pull-request-import": "Pull request import",
  evaluations: "Evaluations",
};

export function SystemPanel() {
  return (
    <QueryData query={useSystemState()}>
      {({ queues, history }) => {
        const idle = queues.filter(({ workers }) => workers === 0);
        const busiest = (queue: string) =>
          Math.max(0, ...(history.find(({ name }) => name === `${queue}.waiting`)?.points.map(({ value }) => value) ?? []));
        return (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Background work</CardTitle>
                <CardDescription>The queues right now. The last column is the busiest hour of the last day, as an average.</CardDescription>
              </div>
              {idle.length > 0 ? <Badge variant="destructive">Worker missing</Badge> : <Badge variant="success">All workers connected</Badge>}
            </CardHeader>
            <DataTable
              columns={["Queue", "Workers", "Waiting", "Active", "Delayed", "Failed", "Most waiting"]}
              rows={queues.map(({ name, workers, waiting, active, delayed, failed }) => ({
                key: name,
                cells: [QUEUES[name] ?? name, ...[workers, waiting, active, delayed, failed, Math.round(busiest(name))].map(formatCount)],
              }))}
            />
          </Card>
        );
      }}
    </QueryData>
  );
}
