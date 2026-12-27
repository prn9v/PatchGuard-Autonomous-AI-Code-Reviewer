"use client";

import { ExternalLinkIcon, FileXIcon, ScanSearchIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Patch } from "@/components/cloth/cloth";
import { FileDiff, LineCounts } from "@/components/pull-requests/file-diff";
import { Branches } from "@/components/pull-requests/pull-request-table";
import { FindingsPanel } from "@/components/reviews/findings-panel";
import { Pagination } from "@/components/shared/pagination";
import { QueryList } from "@/components/shared/query-view";
import { RelativeTime } from "@/components/shared/relative-time";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { PullRequestStatusBadge, ReviewStatusBadge } from "@/components/shared/status-badges";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePullRequest, usePullRequestFiles } from "@/hooks/use-pull-requests";
import { ApiError } from "@/lib/api";
import { formatCount, plural, shortSha } from "@/lib/format";
import type { PullRequestCommit, PullRequestDetail, ReviewSummary } from "@/types/api";

const FILES_PER_PAGE = 50;

export function PullRequestDetailView({ id }: { id: string }) {
  const { data: pullRequest, error, refetch } = usePullRequest(id);
  if (pullRequest) return <Detail pullRequest={pullRequest} />;
  if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
    return (
      <EmptyState
        icon={FileXIcon}
        title="Pull request not found"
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

function Detail({ pullRequest }: { pullRequest: PullRequestDetail }) {
  return (
    <div className="arrive grid grid-cols-1 gap-6">
      <header className="stitch-b flex items-start gap-5 pb-6">
        <Patch seed={pullRequest.id} className="hidden size-24 rounded-md p-2 sm:block" />
        <div className="grid min-w-0 flex-1 gap-3">
        <p className="text-sm text-muted-foreground">
          <Link
            href={`/pull-requests?repository=${pullRequest.repository.id}`}
            className="hover:text-foreground hover:underline"
          >
            {pullRequest.repository.fullName}
          </Link>{" "}
          #{pullRequest.prNumber}
        </p>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="max-w-3xl min-w-0 font-display text-[1.75rem] leading-tight text-balance break-words">
            {pullRequest.title}
          </h1>
          <Button asChild variant="outline" size="sm">
            <a href={pullRequest.htmlUrl} target="_blank" rel="noreferrer">
              View on GitHub
              <ExternalLinkIcon />
            </a>
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
          <PullRequestStatusBadge status={pullRequest.status} />
          <span>
            {pullRequest.author} opened this <RelativeTime value={pullRequest.createdAt} />
          </span>
          <Branches source={pullRequest.sourceBranch} target={pullRequest.targetBranch} />
        </div>
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <Tabs defaultValue="files" className="min-w-0">
          <TabsList>
            <TabsTrigger value="files">Files {formatCount(pullRequest.changedFiles)}</TabsTrigger>
            <TabsTrigger value="commits">Commits {formatCount(pullRequest.commitCount)}</TabsTrigger>
            <TabsTrigger value="findings">Findings</TabsTrigger>
            <TabsTrigger value="description">Description</TabsTrigger>
          </TabsList>
          <TabsContent value="files">
            <Files pullRequest={pullRequest} />
          </TabsContent>
          <TabsContent value="commits">
            <Commits commits={pullRequest.commits} total={pullRequest.commitCount} />
          </TabsContent>
          <TabsContent value="findings">
            <Findings pullRequest={pullRequest} />
          </TabsContent>
          <TabsContent value="description">
            <Card className="p-5">
              {pullRequest.description ? (
                <p className="max-w-prose text-sm leading-6 break-words whitespace-pre-wrap">
                  {pullRequest.description}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">The author did not write a description.</p>
              )}
            </Card>
          </TabsContent>
        </Tabs>
        <Summary pullRequest={pullRequest} />
      </div>
    </div>
  );
}

function Files({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const [page, setPage] = useState(1);
  const query = usePullRequestFiles(pullRequest.id, pullRequest.commitSha, page, FILES_PER_PAGE);
  return (
    <Card className="overflow-hidden">
      <QueryList
        query={query}
        empty={
          <EmptyState icon={FileXIcon} title="No changed files">
            This pull request does not change any files.
          </EmptyState>
        }
      >
        {({ data, meta }) => (
          <>
            {data.map((file) => (
              <FileDiff key={file.id} file={file} />
            ))}
            {(meta.totalPages > 1 || page > 1) && <Pagination meta={meta} onPage={setPage} />}
          </>
        )}
      </QueryList>
    </Card>
  );
}

function Findings({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const review = pullRequest.reviews.find(({ commitSha }) => commitSha === pullRequest.commitSha);
  if (!review) {
    return (
      <Card>
        <EmptyState icon={ScanSearchIcon} title="No findings to show">
          The current commit has no review. Open pull requests are reviewed after each push.
        </EmptyState>
      </Card>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4">
      <p className="text-sm text-muted-foreground">
        {review.summary ?? "The investigation of this commit has no result yet."}{" "}
        <Link href={`/reviews/${review.id}`} className="font-medium text-foreground hover:underline">
          Open the investigation
        </Link>
      </p>
      <FindingsPanel reviewId={review.id} reviewStatus={review.status} />
    </div>
  );
}

function Commits({ commits, total }: { commits: PullRequestCommit[]; total: number }) {
  return (
    <Card>
      <ol className="divide-y">
        {commits.map((commit) => (
          <li key={commit.sha} className="flex items-baseline gap-4 px-4 py-3 text-sm">
            <code className="text-xs text-muted-foreground">{shortSha(commit.sha)}</code>
            <span className="min-w-0 flex-1">
              <span className="block break-words">{commit.message.split("\n")[0]}</span>
              <span className="text-xs text-muted-foreground">{commit.authorName}</span>
            </span>
            {commit.committedAt && (
              <span className="text-xs text-muted-foreground">
                <RelativeTime value={commit.committedAt} />
              </span>
            )}
          </li>
        ))}
      </ol>
      {commits.length < total && (
        <p className="border-t px-4 py-3 text-sm text-muted-foreground">
          GitHub lists only the first {plural(commits.length, "commit")} of {formatCount(total)}.
        </p>
      )}
    </Card>
  );
}

function Summary({ pullRequest }: { pullRequest: PullRequestDetail }) {
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Review</CardTitle>
          <ReviewStatusBadge status={pullRequest.reviewStatus} />
        </CardHeader>
        <CardContent>
          <ReviewHistory reviews={pullRequest.reviews} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm">
            <Row label="Changes">
              <LineCounts additions={pullRequest.additions} deletions={pullRequest.deletions} />
            </Row>
            <Row label="Head commit">
              <code className="text-xs">{shortSha(pullRequest.commitSha)}</code>
            </Row>
            <Row label="Base commit">
              <code className="text-xs">{shortSha(pullRequest.baseCommitSha)}</code>
            </Row>
            <Row label="Updated">
              <RelativeTime value={pullRequest.updatedAt} />
            </Row>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}

function ReviewHistory({ reviews }: { reviews: ReviewSummary[] }) {
  if (reviews.length === 0) {
    return <p className="text-sm text-muted-foreground">No review was requested for this pull request.</p>;
  }
  return (
    <ul className="grid gap-3">
      {reviews.map((review) => (
        <li key={review.id} className="flex items-center justify-between gap-3 text-sm">
          <span>
            <Link href={`/reviews/${review.id}`} className="hover:underline">
              <code className="text-xs">{shortSha(review.commitSha)}</code>
            </Link>
            <span className="block text-xs text-muted-foreground">
              <RelativeTime value={review.createdAt} />
            </span>
          </span>
          <ReviewStatusBadge status={review.status} />
        </li>
      ))}
    </ul>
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
