"use client";

import { FileXIcon, RadioIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { Patch } from "@/components/cloth/cloth";
import { AgentHistory } from "@/components/reviews/agent-history";
import { ApprovalPanel } from "@/components/reviews/approval-panel";
import { FindingsPanel } from "@/components/reviews/findings-panel";
import { ChangedFiles, TaskList } from "@/components/reviews/investigation-lists";
import { PatchesPanel } from "@/components/reviews/patches-panel";
import { PublicationPanel } from "@/components/reviews/publication-panel";
import { ReviewActions } from "@/components/reviews/review-actions";
import { ReviewSidebar } from "@/components/reviews/review-sidebar";
import { VerificationPanel } from "@/components/reviews/verification-panel";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { ReviewStatusBadge } from "@/components/shared/status-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { oneOf, useListParams } from "@/hooks/use-list-params";
import { type StreamState, useReviewStream } from "@/hooks/use-review-stream";
import { isActive, useInvestigation, useReview } from "@/hooks/use-reviews";
import { ApiError } from "@/lib/api";
import { formatCount, shortSha } from "@/lib/format";
import type { Review } from "@/types/api";

const TABS = [
  "approval",
  "findings",
  "verification",
  "patches",
  "publication",
  "rejected",
  "tasks",
  "files",
  "history",
] as const;

export function ReviewView({ id }: { id: string }) {
  const { data: review, error, refetch } = useReview(id);
  if (review) return <ReviewDetail review={review} />;
  if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
    return (
      <EmptyState
        icon={FileXIcon}
        title="Review not found"
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/pull-requests">All pull requests</Link>
          </Button>
        }
      >
        It does not exist, or your GitHub account cannot see its repository.
      </EmptyState>
    );
  }
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-7 w-1/2" />
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="mt-4 h-64" />
    </div>
  );
}

function ReviewDetail({ review }: { review: Review }) {
  const { pullRequest, status } = review;
  const active = isActive(status);
  const awaiting = status === "AWAITING_APPROVAL";
  // Someone else may decide while this page is open.
  const stream = useReviewStream(review.id, active || awaiting);
  const investigation = useInvestigation(review.id);
  const { searchParams, setParams } = useListParams();
  const tab = oneOf(searchParams.get("tab"), TABS) ?? (awaiting ? "approval" : "findings");
  const { data } = investigation;
  const count = (value: number | undefined) => (value === undefined ? "" : ` ${formatCount(value)}`);

  return (
    <div className="arrive grid grid-cols-1 gap-6">
      <header className="stitch-b flex items-start gap-5 pb-6">
        <Patch seed={review.commitSha} className="hidden size-24 rounded-md p-2 sm:block" />
        <div className="grid min-w-0 flex-1 gap-3">
        <p className="text-sm text-muted-foreground">
          <Link href={`/pull-requests/${pullRequest.id}`} className="hover:text-foreground hover:underline">
            {pullRequest.repositoryFullName} #{pullRequest.prNumber}
          </Link>
        </p>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="max-w-3xl min-w-0 font-display text-[1.75rem] leading-tight text-balance break-words">
            {pullRequest.title}
          </h1>
          <ReviewActions review={review} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
          <ReviewStatusBadge status={status} />
          {(active || awaiting) && <StreamBadge state={stream} />}
          <span>
            Investigation of commit <code className="text-xs">{shortSha(review.commitSha)}</code>
          </span>
        </div>
        </div>
      </header>

      {status === "FAILED" && (
        <div
          role="alert"
          className="flex gap-3 rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm"
        >
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium">The review stopped</p>
            <p className="mt-0.5">
              {review.failureReason ?? "An unexpected error occurred."} Starting it again continues with the step that
              failed.
            </p>
          </div>
        </div>
      )}
      {review.summary && <p className="max-w-prose text-base leading-7">{review.summary}</p>}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <Tabs
          value={tab}
          // Filters and the page number belong to the tab that was left.
          onValueChange={(next) => setParams({ tab: next, severity: undefined, category: undefined })}
          className="min-w-0"
        >
          <TabsList>
            <TabsTrigger value="approval">Approval</TabsTrigger>
            <TabsTrigger value="findings">Findings{count(data?.findings.accepted)}</TabsTrigger>
            <TabsTrigger value="verification">Verification</TabsTrigger>
            <TabsTrigger value="patches">Fixes</TabsTrigger>
            <TabsTrigger value="publication">Publication</TabsTrigger>
            <TabsTrigger value="rejected">Rejected{count(data?.findings.rejected)}</TabsTrigger>
            <TabsTrigger value="tasks">Checks{count(data?.tasks.length)}</TabsTrigger>
            <TabsTrigger value="files">Changed files{count(data?.progress?.changedFiles.length)}</TabsTrigger>
            <TabsTrigger value="history">Agent history</TabsTrigger>
          </TabsList>
          <TabsContent value="approval">
            <ApprovalPanel reviewId={review.id} reviewStatus={status} />
          </TabsContent>
          <TabsContent value="findings">
            <FindingsPanel reviewId={review.id} reviewStatus={status} />
          </TabsContent>
          <TabsContent value="verification">
            <VerificationPanel reviewId={review.id} reviewStatus={status} />
          </TabsContent>
          <TabsContent value="patches">
            <PatchesPanel reviewId={review.id} />
          </TabsContent>
          <TabsContent value="publication">
            <PublicationPanel reviewId={review.id} />
          </TabsContent>
          <TabsContent value="rejected">
            <FindingsPanel reviewId={review.id} reviewStatus={status} status="REJECTED" />
          </TabsContent>
          <TabsContent value="tasks">
            <TaskList query={investigation} />
          </TabsContent>
          <TabsContent value="files">
            <ChangedFiles query={investigation} />
          </TabsContent>
          <TabsContent value="history">
            <AgentHistory reviewId={review.id} />
          </TabsContent>
        </Tabs>
        <ReviewSidebar review={review} query={investigation} />
      </div>
    </div>
  );
}

const STREAM: Record<StreamState, string> = {
  connecting: "Connecting",
  live: "Live",
  reconnecting: "Connection lost, reconnecting",
};

function StreamBadge({ state }: { state: StreamState }) {
  const variant = { connecting: "neutral", live: "success", reconnecting: "warning" } as const;
  return (
    <Badge role="status" variant={variant[state]}>
      <RadioIcon aria-hidden />
      {STREAM[state]}
    </Badge>
  );
}
