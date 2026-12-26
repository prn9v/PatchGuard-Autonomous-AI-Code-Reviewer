import type { UseQueryResult } from "@tanstack/react-query";
import { CheckIcon, CircleIcon, LoaderIcon, UserCheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { RelativeTime } from "@/components/shared/relative-time";
import { ErrorState, RowsSkeleton } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCount, formatDuration } from "@/lib/format";
import { PRIORITY, RISK_CATEGORY } from "@/lib/review-labels";
import { cn } from "@/lib/utils";
import type { Investigation, InvestigationStage, Review } from "@/types/api";

const STEPS: { stage: InvestigationStage; label: string }[] = [
  { stage: "PLANNING", label: "Plan from the diff" },
  { stage: "EXPLORING", label: "Explore related code" },
  { stage: "CLASSIFYING", label: "Classify risk" },
  { stage: "INVESTIGATING", label: "Look for defects" },
  { stage: "CRITIQUING", label: "Challenge each finding" },
  { stage: "VERIFYING", label: "Test in the sandbox" },
  { stage: "AWAITING_APPROVAL", label: "Wait for a decision" },
  { stage: "PUBLISHING", label: "Publish or close" },
];

export function ReviewSidebar({ review, query }: { review: Review; query: UseQueryResult<Investigation> }) {
  const { data } = query;
  if (!data) {
    return (
      <Card>
        {query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <RowsSkeleton rows={5} />
        )}
      </Card>
    );
  }
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Progress</CardTitle>
          {data.progress && data.progress.iteration > 0 && (
            <span className="text-xs text-muted-foreground tabular-nums">
              Round {data.progress.iteration} of up to {data.maxIterations}
            </span>
          )}
        </CardHeader>
        <CardContent>
          <Steps review={review} stage={data.progress?.stage ?? "PLANNING"} />
        </CardContent>
      </Card>
      <Risks investigation={data} />
      <Card>
        <CardHeader>
          <CardTitle>Tokens and time</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm tabular-nums">
            <Row label="Input tokens">{formatCount(data.tokenUsage.inputTokens)}</Row>
            <Row label="Output tokens">{formatCount(data.tokenUsage.outputTokens)}</Row>
            <Row label="Total tokens">{formatCount(data.tokenUsage.totalTokens)}</Row>
            <Row label="Related files read">{formatCount(data.progress?.exploredFiles.length ?? 0)}</Row>
            {review.startedAt && (
              <Row label="Started">
                <RelativeTime value={review.startedAt} />
              </Row>
            )}
            {review.startedAt && review.completedAt && (
              <Row label="Start to finish">
                {formatDuration(Date.parse(review.completedAt) - Date.parse(review.startedAt))}
              </Row>
            )}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}

function Steps({ review, stage }: { review: Review; stage: InvestigationStage }) {
  // Fixes are written between two requests for a decision.
  const shown = stage === "GENERATING_FIXES" ? "AWAITING_APPROVAL" : stage;
  const current = shown === "COMPLETED" ? STEPS.length : STEPS.findIndex((step) => step.stage === shown);
  return (
    <ol className="grid gap-3 text-sm">
      {STEPS.map(({ stage: step, label }, index) => {
        const done = index < current;
        const running = index === current && review.status === "RUNNING";
        const waiting = index === current && review.status === "AWAITING_APPROVAL";
        const Icon = done ? CheckIcon : running ? LoaderIcon : waiting ? UserCheckIcon : CircleIcon;
        return (
          <li
            key={step}
            aria-current={running || waiting ? "step" : undefined}
            className={cn("flex items-center gap-2.5", !done && !running && !waiting && "text-muted-foreground")}
          >
            <Icon
              aria-hidden
              className={cn("size-4", done && "text-success", running && "text-info motion-safe:animate-spin", waiting && "text-warning")}
            />
            {label}
            <span className="sr-only">{done ? "(done)" : running ? "(running)" : waiting ? "(waiting for a person)" : "(not done)"}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Risks({ investigation: { progress } }: { investigation: Investigation }) {
  const risks = progress?.riskCategories ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Risk areas</CardTitle>
      </CardHeader>
      <CardContent>
        {risks.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {progress?.stage === "COMPLETED" ? "No sensitive area is affected." : "Known once risk is classified."}
          </p>
        ) : (
          <ul className="grid gap-3">
            {risks.map(({ category, level, reasons }) => (
              <li key={category} className="flex items-start justify-between gap-3 text-sm">
                <span className="min-w-0">
                  {RISK_CATEGORY[category]}
                  {reasons[0] && (
                    <span className="block text-xs break-words text-muted-foreground">{reasons[0]}</span>
                  )}
                </span>
                <Badge variant={PRIORITY[level].variant}>{PRIORITY[level].label}</Badge>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
