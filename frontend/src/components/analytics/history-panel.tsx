"use client";

import { HistoryIcon } from "lucide-react";
import Link from "next/link";
import { FilterSelect } from "@/components/shared/filter-select";
import { Pagination } from "@/components/shared/pagination";
import { QueryList } from "@/components/shared/query-view";
import { RelativeTime } from "@/components/shared/relative-time";
import { EmptyState } from "@/components/shared/states";
import { REVIEW_STATUS, ReviewStatusBadge } from "@/components/shared/status-badges";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useReviewHistory } from "@/hooks/use-analytics";
import { oneOf, useListParams } from "@/hooks/use-list-params";
import { usePageSize } from "@/hooks/use-page-size";
import { formatCount } from "@/lib/format";
import { formatCompact, formatCost, formatTime } from "@/lib/metrics";
import type { AnalyticsQuery } from "@/services/analytics.service";
import { REVIEW_STATUSES } from "@/types/api";

const NUMBERS = ["Findings", "Critical", "Verified", "Review time", "Sandbox time", "Tokens", "Cost"];

export function HistoryPanel({ query }: { query: AnalyticsQuery }) {
  const { searchParams, page, setParams } = useListParams();
  const [pageSize] = usePageSize();
  const status = oneOf(searchParams.get("status"), REVIEW_STATUSES);
  const history = useReviewHistory({ ...query, page, pageSize, status });
  return (
    <div className="grid gap-4">
      <FilterSelect
        label="Review status"
        allLabel="Any status"
        value={status}
        options={REVIEW_STATUSES.filter((value) => value !== "PENDING").map((value) => ({ value, label: REVIEW_STATUS[value].label }))}
        onChange={(value) => setParams({ status: value })}
      />
      <Card>
        <QueryList
          query={history}
          empty={
            <EmptyState icon={HistoryIcon} title="No reviews in this period">
              Choose a longer period, or start a review from a pull request.
            </EmptyState>
          }
        >
          {({ data, meta }) => (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Pull request</TableHead>
                    <TableHead>Status</TableHead>
                    {NUMBERS.map((name) => (
                      <TableHead key={name} className="text-right">
                        {name}
                      </TableHead>
                    ))}
                    <TableHead className="text-right">Started</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((item) => (
                    <TableRow key={item.reviewId}>
                      <TableCell className="min-w-48">
                        <Link href={`/reviews/${item.reviewId}`} className="font-medium hover:underline">
                          {item.title}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {item.repositoryFullName} #{item.prNumber}
                        </p>
                      </TableCell>
                      <TableCell>
                        <ReviewStatusBadge status={item.status} />
                      </TableCell>
                      {[
                        formatCount(item.findings),
                        formatCount(item.criticalFindings),
                        formatCount(item.verifiedFindings),
                        item.duration === null ? "–" : formatTime(item.duration),
                        item.sandboxTime === null ? "–" : formatTime(item.sandboxTime),
                        formatCompact(item.tokens),
                        formatCost(item.estimatedCost),
                      ].map((value, index) => (
                        <TableCell key={NUMBERS[index]} className="text-right whitespace-nowrap tabular-nums">
                          {value}
                        </TableCell>
                      ))}
                      <TableCell className="text-right text-muted-foreground">
                        <RelativeTime value={item.startedAt} />
                      </TableCell>
                    </TableRow>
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
