"use client";

import Link from "next/link";
import { toast } from "sonner";
import { CategoryResults } from "@/components/evaluations/category-results";
import { EvaluationResults } from "@/components/evaluations/evaluation-results";
import { MetricTile } from "@/components/shared/metric-tile";
import { PageHeader } from "@/components/shared/page-header";
import { QueryData } from "@/components/shared/query-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useCurrentUser } from "@/hooks/use-auth";
import { isRunning, useCancelEvaluation, useEvaluation } from "@/hooks/use-evaluations";
import { toApiError } from "@/lib/api";
import { formatCount, formatDateTime, plural } from "@/lib/format";
import { ENGINE, EVALUATION_STATUS, formatCompact, formatCost, formatPercent, formatTime, GROUP } from "@/lib/metrics";
import type { EvaluationDetail } from "@/types/analytics";

export function EvaluationView({ id }: { id: string }) {
  const query = useEvaluation(id);
  return (
    <div className="grid grid-cols-1 gap-6">
      <Link href="/evaluations" className="w-fit text-sm text-muted-foreground hover:text-foreground">
        ← Evaluations
      </Link>
      <QueryData query={query}>{(evaluation) => <Detail evaluation={evaluation} />}</QueryData>
    </div>
  );
}

function Detail({ evaluation }: { evaluation: EvaluationDetail }) {
  const { id, engine, model, groups, status, failureReason, metrics, completedFixtures, totalFixtures, createdAt } = evaluation;
  const running = isRunning(status);
  const usesGemini = engine === "GEMINI";
  return (
    <>
      <PageHeader
        title={model ?? ENGINE[engine].label}
        description={`${groups.length === 0 ? "Whole benchmark" : groups.map((group) => GROUP[group]).join(", ")}, version ${evaluation.datasetVersion}, ${formatDateTime(createdAt)}. ${ENGINE[engine].hint}`}
        action={
          <div className="flex items-center gap-3">
            <Badge variant={EVALUATION_STATUS[status].variant}>{EVALUATION_STATUS[status].label}</Badge>
            {running && <CancelButton id={id} />}
          </div>
        }
      />
      {running && (
        <div className="grid gap-2">
          <p className="text-sm text-muted-foreground" role="status">
            {completedFixtures} of {totalFixtures} pull requests reviewed. The numbers below are preliminary.
          </p>
          <progress className="h-2 w-full accent-chart-1" max={totalFixtures} value={completedFixtures} aria-label="Progress" />
        </div>
      )}
      {failureReason && (
        <Card>
          <CardContent className="pt-5 text-sm">
            <p className="font-medium text-destructive">The evaluation stopped</p>
            <p className="mt-1">{failureReason}</p>
          </CardContent>
        </Card>
      )}
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Share label="Precision" value={metrics.precision} hint={`${metrics.truePositives} of ${metrics.truePositives + metrics.falsePositives} findings were real bugs`} />
        <Share label="Recall" value={metrics.recall} hint={`${metrics.truePositives} of ${metrics.truePositives + metrics.falseNegatives} bugs were found`} />
        <Share label="F1" value={metrics.f1Score} hint="Balance of precision and recall" />
        <Share label="False positive rate" value={metrics.falsePositiveRate} hint={`${metrics.cleanWithFindings} of ${plural(metrics.cleanFixtures, "correct pull request")} had a finding`} />
        <MetricTile label="Passed" value={`${metrics.passedFixtures} of ${metrics.measuredFixtures}`} hint={metrics.failedFixtures > 0 ? `${plural(metrics.failedFixtures, "review")} failed and ${metrics.failedFixtures === 1 ? "is" : "are"} not counted` : "Every bug found and nothing else"} />
        <MetricTile label="Median time" value={formatTime(metrics.p50Latency)} muted={metrics.p50Latency === null} hint={`Average ${formatTime(metrics.averageLatency)}, P95 ${formatTime(metrics.p95Latency)}`} />
        {usesGemini && (
          <>
            <MetricTile label="Estimated cost" value={formatCost(metrics.estimatedCost)} muted={metrics.estimatedCost === null} hint={`${formatCompact(metrics.totalTokens)} tokens`} />
            <Share label="Agent failure rate" value={metrics.agentFailureRate} hint={`Of ${formatCount(metrics.agentSteps)} steps`} />
          </>
        )}
      </dl>
      {evaluation.judgeEnabled && evaluation.judgeAccuracy !== null && (
        <p className="max-w-prose text-sm text-muted-foreground">
          The judge answered {formatPercent(evaluation.judgeAccuracy)} of the labelled examples correctly
          {evaluation.judgeAccuracy < 0.9
            ? ", which is not enough, so only the rules decided."
            : `. With the rules alone, precision is ${formatPercent(metrics.rulesOnly.precision)} and recall ${formatPercent(metrics.rulesOnly.recall)}.`}
        </p>
      )}
      <CategoryResults categories={metrics.categories} />
      <EvaluationResults id={id} completed={completedFixtures} />
    </>
  );
}

const Share = ({ label, value, hint }: { label: string; value: number | null; hint: string }) => (
  <MetricTile label={label} value={formatPercent(value)} muted={value === null} hint={hint} />
);

function CancelButton({ id }: { id: string }) {
  const { data: user } = useCurrentUser();
  const cancel = useCancelEvaluation();
  if (user?.role !== "ADMIN") return null;
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={cancel.isPending}
      onClick={() => cancel.mutate(id, { onError: (error) => toast.error(toApiError(error).message) })}
    >
      Cancel
    </Button>
  );
}
