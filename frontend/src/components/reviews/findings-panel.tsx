"use client";

import { SearchXIcon, ShieldCheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { FilterSelect } from "@/components/shared/filter-select";
import { Pagination } from "@/components/shared/pagination";
import { QueryList } from "@/components/shared/query-view";
import { EmptyState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { oneOf, useListParams } from "@/hooks/use-list-params";
import { usePageSize } from "@/hooks/use-page-size";
import { isActive, useFindings } from "@/hooks/use-reviews";
import { CATEGORY, rejectionLabel, SEVERITY, VERDICT, VERIFICATION } from "@/lib/review-labels";
import { type Evidence, type Finding, FINDING_CATEGORIES, type ReviewStatus, SEVERITIES } from "@/types/api";

const SEVERITY_OPTIONS = SEVERITIES.map((value) => ({ value, label: SEVERITY[value].label }));
const CATEGORY_OPTIONS = FINDING_CATEGORIES.map((value) => ({ value, label: CATEGORY[value] }));

export function FindingsPanel({
  reviewId,
  reviewStatus,
  status = "ACCEPTED",
}: {
  reviewId: string;
  reviewStatus: ReviewStatus;
  status?: "ACCEPTED" | "REJECTED";
}) {
  const { searchParams, page, setParams } = useListParams();
  const [pageSize] = usePageSize();
  const severity = oneOf(searchParams.get("severity"), SEVERITIES);
  const category = oneOf(searchParams.get("category"), FINDING_CATEGORIES);
  const query = useFindings(reviewId, reviewStatus, { status, severity, category, page, pageSize });

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="flex flex-wrap gap-2">
        <FilterSelect
          label="Severity"
          allLabel="All severities"
          value={severity}
          options={SEVERITY_OPTIONS}
          onChange={(value) => setParams({ severity: value })}
        />
        <FilterSelect
          label="Category"
          allLabel="All categories"
          value={category}
          options={CATEGORY_OPTIONS}
          onChange={(value) => setParams({ category: value })}
        />
      </div>
      <Card>
        <QueryList
          query={query}
          rows={3}
          empty={
            severity || category ? (
              <EmptyState icon={SearchXIcon} title="No findings match">
                Change the severity or the category to see more.
              </EmptyState>
            ) : (
              <NoFindings reviewStatus={reviewStatus} status={status} />
            )
          }
        >
          {({ data, meta }) => (
            <>
              <ul className="divide-y">
                {data.map((finding) => (
                  <li key={finding.id}>
                    <FindingItem finding={finding} />
                  </li>
                ))}
              </ul>
              {(meta.totalPages > 1 || page > 1) && (
                <Pagination meta={meta} onPage={(next) => setParams({ page: next })} />
              )}
            </>
          )}
        </QueryList>
      </Card>
    </div>
  );
}

function NoFindings({ reviewStatus, status }: { reviewStatus: ReviewStatus; status: "ACCEPTED" | "REJECTED" }) {
  if (status === "REJECTED") {
    return (
      <EmptyState icon={ShieldCheckIcon} title="Nothing was rejected">
        Findings that the critic does not accept are listed here with the reason.
      </EmptyState>
    );
  }
  if (reviewStatus === "COMPLETED" || reviewStatus === "AWAITING_APPROVAL") {
    return (
      <EmptyState icon={ShieldCheckIcon} title="No defects found">
        Every possible problem was checked, and none had enough evidence.
      </EmptyState>
    );
  }
  return (
    <EmptyState icon={ShieldCheckIcon} title="No findings yet">
      {isActive(reviewStatus)
        ? "Findings appear here as soon as the critic accepts them."
        : "The review stopped before a finding was accepted."}
    </EmptyState>
  );
}

export function FindingItem({ finding, children }: { finding: Finding; children?: ReactNode }) {
  const verification = VERIFICATION[finding.verificationStatus];
  const rejected = finding.status === "REJECTED";
  return (
    <article className="grid grid-cols-1 gap-5 px-5 py-6 sm:px-6">
      <header className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={SEVERITY[finding.severity].variant}>{SEVERITY[finding.severity].label}</Badge>
          <Badge>{CATEGORY[finding.category]}</Badge>
          {!rejected && (
            <Badge variant={verification.variant} title={verification.hint}>
              {verification.label}
            </Badge>
          )}
          {!rejected && finding.verification && (
            <Badge variant={VERDICT[finding.verification.status].variant}>
              {VERDICT[finding.verification.status].label}
            </Badge>
          )}
          {finding.editedAt && <Badge variant="info">Edited</Badge>}
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {Math.round(finding.confidence * 100)}% confidence
          </span>
        </div>
        <h3 className="mt-1 text-xl leading-snug font-extrabold text-balance break-words">{finding.title}</h3>
        <code className="text-xs break-all text-muted-foreground">
          {finding.filePath}:{lines(finding.lineNumber, finding.endLine)}
        </code>
      </header>
      {rejected && (
        <p className="rounded-md bg-muted px-4 py-3 text-sm break-words">
          <span className="font-medium">{rejectionLabel(finding.rejectionReason)}.</span> {finding.criticNotes}
        </p>
      )}
      <Text>{finding.description}</Text>
      {finding.evidence.length > 0 && (
        <Section title="Evidence">
          <ul className="grid grid-cols-1 gap-2">
            {finding.evidence.map((item, index) => (
              <EvidenceQuote key={index} evidence={item} />
            ))}
          </ul>
        </Section>
      )}
      <Section title="Impact">
        <Text>{finding.impact}</Text>
      </Section>
      {finding.suggestedFix && (
        <Section title="Suggested fix">
          <Text>{finding.suggestedFix}</Text>
        </Section>
      )}
      {!rejected && finding.criticNotes && (
        <Section title="Critic">
          <Text>{finding.criticNotes}</Text>
        </Section>
      )}
      {!rejected && finding.verification && (
        <Section title="Sandbox">
          <Text>{finding.verification.explanation}</Text>
        </Section>
      )}
      {children}
    </article>
  );
}

function EvidenceQuote({ evidence }: { evidence: Evidence }) {
  return (
    <li className="overflow-hidden rounded-md border border-l-4 border-l-stitch">
      <p className="border-b bg-muted px-3 py-1.5 text-xs break-all text-muted-foreground">
        <code>
          {evidence.filePath}:{lines(evidence.startLine, evidence.endLine)}
        </code>
        {evidence.source === "REMOVED" && " (removed by this pull request)"}
      </p>
      <pre className="overflow-x-auto px-3 py-2 text-xs leading-5">
        <code>{evidence.quote}</code>
      </pre>
    </li>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-1.5">
      <h4 className="text-sm font-bold">{title}</h4>
      {children}
    </section>
  );
}

function Text({ children }: { children: string }) {
  return <p className="max-w-prose text-sm leading-6 break-words whitespace-pre-wrap">{children}</p>;
}

const lines = (start: number, end: number): string => (end > start ? `${start}–${end}` : String(start));
