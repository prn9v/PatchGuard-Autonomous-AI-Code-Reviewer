"use client";

import { ChevronRightIcon, FlaskConicalIcon } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isActive, useFindings, useVerification } from "@/hooks/use-reviews";
import { formatCount, formatDuration, shortSha } from "@/lib/format";
import { STEP_OUTCOME, VERDICT, VERIFICATION_RUN } from "@/lib/review-labels";
import type { ReviewStatus, SandboxVerdict, VerificationResult, VerificationRun, VerificationStep } from "@/types/api";

export function VerificationPanel({ reviewId, reviewStatus }: { reviewId: string; reviewStatus: ReviewStatus }) {
  const query = useVerification(reviewId, reviewStatus);
  if (!query.data) {
    return (
      <Card>{query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <RowsSkeleton rows={4} />}</Card>
    );
  }
  const runs = query.data;
  if (runs.length === 0) {
    return (
      <Card>
        <EmptyState icon={FlaskConicalIcon} title="Nothing was tested yet">
          {isActive(reviewStatus)
            ? "Once the critic has accepted findings, the tests of the pull request run in a sandbox."
            : "The sandbox runs only for reviews with findings."}
        </EmptyState>
      </Card>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4">
      <Totals runs={runs} />
      <Verdicts reviewId={reviewId} reviewStatus={reviewStatus} runs={runs} />
      {runs.map((run) => (
        <Run key={run.id} run={run} />
      ))}
    </div>
  );
}

const resultsOf = (runs: VerificationRun[], kind: VerificationResult["kind"]) =>
  runs.flatMap(({ results }) => results.filter((result) => result.kind === kind));

function Totals({ runs }: { runs: VerificationRun[] }) {
  const head = runs.filter(({ target }) => target === "HEAD");
  const tests = resultsOf(head, "TEST");
  const count = (status: VerificationResult["status"]) => formatCount(tests.filter((test) => test.status === status).length);
  const running = runs.some(({ status }) => status === "RUNNING");
  const totals: [string, string][] = [
    ["Tests passed", count("PASSED")],
    ["Tests failed", count("FAILED")],
    ["Tests skipped", count("SKIPPED")],
    ["Analysis problems", formatCount(resultsOf(head, "ANALYSIS").length)],
    ["Duration", running ? "Running" : formatDuration(runs.reduce((sum, { duration }) => sum + (duration ?? 0), 0))],
  ];
  return (
    <Card>
      <dl className="grid grid-cols-2 gap-4 px-5 py-4 sm:grid-cols-5">
        {totals.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1.5 font-display text-xl leading-none">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Verdicts({ reviewId, reviewStatus, runs }: { reviewId: string; reviewStatus: ReviewStatus; runs: VerificationRun[] }) {
  const findings = useFindings(reviewId, reviewStatus, { status: "ACCEPTED", page: 1, pageSize: 100 });
  const verdicts = resultsOf(runs, "FINDING").flatMap((result) => {
    const finding = findings.data?.data.find(({ id }) => id === result.findingId);
    return finding ? [{ finding, result }] : [];
  });
  if (verdicts.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>What this says about the findings</CardTitle>
      </CardHeader>
      <ul className="divide-y border-t">
        {verdicts.map(({ finding, result }) => {
          const verdict = VERDICT[result.status as SandboxVerdict];
          return (
            <li key={result.id} className="grid gap-1.5 px-5 py-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 font-medium break-words">{finding.title}</p>
                <Badge variant={verdict.variant}>{verdict.label}</Badge>
              </div>
              <p className="max-w-prose leading-6 break-words text-muted-foreground">{result.output}</p>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Run({ run }: { run: VerificationRun }) {
  const failed = run.results.filter(({ kind, status }) => kind === "TEST" && status === "FAILED");
  const issues = run.results.filter(({ kind }) => kind === "ANALYSIS");
  const status = VERIFICATION_RUN[run.status];
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>{run.target === "HEAD" ? "With this pull request" : "Before this pull request"}</CardTitle>
          <p className="mt-1 text-xs break-words text-muted-foreground">
            {[run.executionEnvironment, run.projectRoot && `in ${run.projectRoot}`].filter(Boolean).join(" ")}
            {run.executionEnvironment ? ", commit " : "Commit "}
            <code>{shortSha(run.commitSha)}</code>
            {run.exitCode !== null && `, exit code ${run.exitCode}`}
          </p>
        </div>
        <Badge variant={status.variant}>{status.label}</Badge>
      </CardHeader>
      {run.notes.length > 0 && (
        <CardContent>
          <ul className="grid gap-1 text-sm">
            {run.notes.map((note, index) => (
              <li key={index} className="break-words">
                {note}
              </li>
            ))}
          </ul>
        </CardContent>
      )}
      {failed.length > 0 && <Results title="Failed tests" results={failed} />}
      {issues.length > 0 && <Results title="Reported by static analysis" results={issues} />}
      {run.steps.map((step, index) => (
        <Step key={index} step={step} />
      ))}
    </Card>
  );
}

function Results({ title, results }: { title: string; results: VerificationResult[] }) {
  return (
    <div className="border-t px-5 py-4">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <ul className="mt-2 grid gap-3">
        {results.map((result) => (
          <li key={result.id} className="grid grid-cols-1 gap-1.5 text-sm">
            <span className="break-words">{result.testName}</span>
            {result.errorOutput && <Log>{result.errorOutput}</Log>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Step({ step }: { step: VerificationStep }) {
  const outcome = STEP_OUTCOME[step.outcome];
  return (
    <details className="group border-t">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
        <span className="min-w-0 flex-1 font-medium">{step.tool}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{formatDuration(step.durationMs)}</span>
        <Badge variant={outcome.variant}>{outcome.label}</Badge>
      </summary>
      <div className="grid grid-cols-1 gap-3 border-t bg-background px-5 py-4 text-sm">
        <Output label="Command">{step.command}</Output>
        {step.stdout && <Output label="Output">{step.stdout}</Output>}
        {step.stderr && <Output label="Error output">{step.stderr}</Output>}
        {!step.stdout && !step.stderr && <p className="text-muted-foreground">It printed nothing.</p>}
      </div>
    </details>
  );
}

const Output = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-1 gap-1.5">
    <p className="text-xs font-medium text-muted-foreground">{label}</p>
    <Log>{children}</Log>
  </div>
);

const Log = ({ children }: { children: ReactNode }) => (
  <pre tabIndex={0} className="max-h-80 overflow-auto rounded-md border bg-muted px-3 py-2 font-mono text-xs leading-5">
    {children}
  </pre>
);
