"use client";

import { ChevronRightIcon, ListChecksIcon } from "lucide-react";
import { useState } from "react";
import { FilterSelect } from "@/components/shared/filter-select";
import { Pagination } from "@/components/shared/pagination";
import { QueryList } from "@/components/shared/query-view";
import { EmptyState } from "@/components/shared/states";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { useEvaluationResults } from "@/hooks/use-evaluations";
import { usePageSize } from "@/hooks/use-page-size";
import { formatDuration } from "@/lib/format";
import { formatCompact, formatCost, formatLanguage, GROUP, humanize } from "@/lib/metrics";
import { CATEGORY, SEVERITY } from "@/lib/review-labels";
import { BUG_GROUPS, type BugGroup, type EvaluationResult } from "@/types/analytics";

const OUTCOME: Record<EvaluationResult["findings"][number]["outcome"], { label: string; variant: BadgeVariant }> = {
  TRUE_POSITIVE: { label: "Real bug", variant: "success" },
  FALSE_POSITIVE: { label: "Wrong", variant: "destructive" },
  DUPLICATE: { label: "Repeats a bug", variant: "neutral" },
};

export function EvaluationResults({ id, completed }: { id: string; completed: number }) {
  const [pageSize] = usePageSize();
  const [filter, setFilter] = useState<{ page: number; group?: BugGroup; passed?: boolean }>({ page: 1 });
  const query = useEvaluationResults(id, completed, { ...filter, pageSize });
  return (
    <Card>
      <CardHeader className="flex-wrap items-center">
        <CardTitle>Pull requests</CardTitle>
        <div className="flex flex-wrap gap-2">
          <FilterSelect
            label="Group"
            allLabel="All groups"
            value={filter.group}
            options={BUG_GROUPS.map((value) => ({ value, label: GROUP[value] }))}
            onChange={(group) => setFilter({ ...filter, page: 1, group: group as BugGroup | undefined })}
          />
          <FilterSelect
            label="Outcome"
            allLabel="Any outcome"
            value={filter.passed === undefined ? undefined : String(filter.passed)}
            options={[
              { value: "true", label: "Passed" },
              { value: "false", label: "Not passed" },
            ]}
            onChange={(passed) => setFilter({ ...filter, page: 1, passed: passed === undefined ? undefined : passed === "true" })}
          />
        </div>
      </CardHeader>
      <QueryList
        query={query}
        empty={
          <EmptyState icon={ListChecksIcon} title="No results">
            Results appear here one by one while the evaluation runs.
          </EmptyState>
        }
      >
        {({ data, meta }) => (
          <>
            <ul className="divide-y border-t">
              {data.map((result) => (
                <Result key={result.id} result={result} />
              ))}
            </ul>
            <Pagination meta={meta} onPage={(page) => setFilter({ ...filter, page })} />
          </>
        )}
      </QueryList>
    </Card>
  );
}

function outcomeOf({ status, passed, isCleanPR, falseNegatives, falsePositives }: EvaluationResult): { label: string; variant: BadgeVariant } {
  if (status === "FAILED") return { label: "Review failed", variant: "warning" };
  if (passed) return { label: "Passed", variant: "success" };
  if (isCleanPR || (falseNegatives === 0 && falsePositives > 0)) return { label: "Wrong finding", variant: "destructive" };
  return { label: falsePositives > 0 ? "Missed, wrong finding" : "Missed", variant: "destructive" };
}

function Result({ result }: { result: EvaluationResult }) {
  const { title, group, bugCategory, language, latency, tokenUsage, estimatedCost, failureReason, expected, findings } = result;
  const outcome = outcomeOf(result);
  return (
    <li>
      <details className="group text-sm">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{title}</span>
            <span className="text-xs text-muted-foreground">
              {bugCategory ? `${GROUP[group]}, ${humanize(bugCategory).toLowerCase()}` : "Correct pull request"}, {formatLanguage(language)}
            </span>
          </span>
          <Badge variant={outcome.variant}>{outcome.label}</Badge>
        </summary>
        <div className="grid gap-4 px-5 pt-1 pb-5 pl-12">
          {failureReason && <p>{failureReason}</p>}
          {expected.map((bug) => (
            <Entry
              key={bug.id}
              badge={bug.found ? { label: "Found", variant: "success" } : { label: "Missed", variant: "destructive" }}
              heading={`Known bug: ${bug.title}`}
              text={bug.description}
              place={`${bug.filePath}:${bug.startLine}`}
              kind={`${CATEGORY[bug.category]}, ${SEVERITY[bug.severity].label.toLowerCase()}`}
            />
          ))}
          {findings.map((finding, index) => (
            <Entry
              key={index}
              badge={OUTCOME[finding.outcome]}
              heading={`Reported: ${finding.title}`}
              text={finding.description === finding.title ? "" : finding.description}
              place={`${finding.filePath}:${finding.lineNumber}`}
              kind={`${CATEGORY[finding.category]}${finding.decidedBy === "GEMINI_JUDGE" ? ", matched by the Gemini judge" : ""}`}
            />
          ))}
          {findings.length === 0 && !failureReason && <p className="text-muted-foreground">Nothing was reported.</p>}
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatDuration(latency)}
            {tokenUsage > 0 && `, ${formatCompact(tokenUsage)} tokens, ${formatCost(estimatedCost)}`}
          </p>
        </div>
      </details>
    </li>
  );
}

function Entry({ badge, heading, text, place, kind }: { badge: { label: string; variant: BadgeVariant }; heading: string; text: string; place: string; kind: string }) {
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={badge.variant}>{badge.label}</Badge>
        <span className="font-medium">{heading}</span>
      </div>
      {text && <p className="max-w-prose">{text}</p>}
      <p className="text-xs text-muted-foreground">
        <code>{place}</code>, {kind}
      </p>
    </div>
  );
}
