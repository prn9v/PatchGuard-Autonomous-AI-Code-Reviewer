"use client";

import { FlaskConicalIcon } from "lucide-react";
import Link from "next/link";
import { RunDialog } from "@/components/evaluations/run-dialog";
import { MetricTile } from "@/components/shared/metric-tile";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { QueryList } from "@/components/shared/query-view";
import { RelativeTime } from "@/components/shared/relative-time";
import { EmptyState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCurrentUser } from "@/hooks/use-auth";
import { useBenchmark, useEvaluations } from "@/hooks/use-evaluations";
import { useListParams } from "@/hooks/use-list-params";
import { usePageSize } from "@/hooks/use-page-size";
import { ENGINE, EVALUATION_STATUS, formatPercent, GROUP } from "@/lib/metrics";
import type { EvaluationRun } from "@/types/analytics";

const SHARES = [
  ["Precision", "precision"],
  ["Recall", "recall"],
  ["F1", "f1Score"],
  ["False positive rate", "falsePositiveRate"],
] as const;

export function EvaluationsView() {
  const { page, setParams } = useListParams();
  const [pageSize] = usePageSize();
  const { data: user } = useCurrentUser();
  const { data: benchmark } = useBenchmark();
  const query = useEvaluations({ page, pageSize });
  const isAdmin = user?.role === "ADMIN";
  const count = (matches: (fixture: NonNullable<typeof benchmark>["fixtures"][number]) => boolean) => String(benchmark?.fixtures.filter(matches).length ?? "–");
  return (
    <div className="arrive grid grid-cols-1 gap-6">
      <PageHeader
        title="Evaluations"
        description="How well PatchGuard finds bugs, measured on pull requests whose bugs are known."
        action={isAdmin && benchmark && <RunDialog benchmark={benchmark} />}
      />
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricTile label="Pull requests in the benchmark" value={count(() => true)} hint={benchmark && `Version ${benchmark.version}`} />
        <MetricTile label="With a known bug" value={count(({ isCleanPR }) => !isCleanPR)} />
        <MetricTile label="Correct" value={count(({ isCleanPR }) => isCleanPR)} hint="Every finding in them is wrong" />
        <MetricTile label="From open source projects" value={count(({ source }) => source === "REAL_WORLD")} hint="Based on changes that really happened" />
      </dl>
      <Card>
        <CardHeader>
          <CardTitle>Runs</CardTitle>
        </CardHeader>
        <QueryList
          query={query}
          empty={
            <EmptyState icon={FlaskConicalIcon} title="No evaluation yet">
              {isAdmin ? "Run the benchmark to measure precision and recall." : "An admin can run the benchmark to measure precision and recall."}
            </EmptyState>
          }
        >
          {({ data, meta }) => (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reviewer</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Passed</TableHead>
                    {SHARES.map(([label]) => (
                      <TableHead key={label} className="text-right">
                        {label}
                      </TableHead>
                    ))}
                    <TableHead className="text-right">Created</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((run) => (
                    <RunRow key={run.id} run={run} />
                  ))}
                </TableBody>
              </Table>
              <Pagination meta={meta} onPage={(next) => setParams({ page: next })} />
            </>
          )}
        </QueryList>
      </Card>
    </div>
  );
}

function RunRow({ run }: { run: EvaluationRun }) {
  const { id, engine, model, groups, status, completedFixtures, totalFixtures, passedFixtures, createdAt } = run;
  return (
    <TableRow>
      <TableCell className="min-w-44">
        <Link href={`/evaluations/${id}`} className="font-medium hover:underline">
          {model ?? ENGINE[engine].label}
        </Link>
        <p className="text-xs text-muted-foreground">{groups.length === 0 ? "Whole benchmark" : groups.map((group) => GROUP[group]).join(", ")}</p>
      </TableCell>
      <TableCell>
        <Badge variant={EVALUATION_STATUS[status].variant}>{EVALUATION_STATUS[status].label}</Badge>
      </TableCell>
      <TableCell className="text-right whitespace-nowrap tabular-nums">
        {passedFixtures} of {completedFixtures}
        {completedFixtures < totalFixtures && <span className="text-muted-foreground"> ({totalFixtures} planned)</span>}
      </TableCell>
      {SHARES.map(([label, key]) => (
        <TableCell key={label} className="text-right tabular-nums">
          {run[key] === null ? "–" : formatPercent(run[key])}
        </TableCell>
      ))}
      <TableCell className="text-right text-muted-foreground">
        <RelativeTime value={createdAt} />
      </TableCell>
    </TableRow>
  );
}
