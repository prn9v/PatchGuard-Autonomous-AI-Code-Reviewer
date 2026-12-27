"use client";

import Link from "next/link";
import { NoPullRequests } from "@/components/pull-requests/pull-requests-view";
import { Patch } from "@/components/cloth/cloth";
import { QueryList } from "@/components/shared/query-view";
import { RelativeTime } from "@/components/shared/relative-time";
import { PullRequestStatusBadge } from "@/components/shared/status-badges";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { usePullRequests } from "@/hooks/use-pull-requests";

export function LatestPullRequests() {
  const query = usePullRequests({ pageSize: 6 });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Latest pull requests</CardTitle>
        <Link
          href="/pull-requests"
          className="text-sm text-muted-foreground hover:text-foreground hover:underline"
        >
          View all
        </Link>
      </CardHeader>
      <div className="border-t">
        <QueryList query={query} empty={<NoPullRequests />}>
          {({ data }) => (
            <ul className="divide-y">
              {data.map((pullRequest) => (
                <li key={pullRequest.id} className="flex items-center gap-3.5 px-5 py-3 text-sm">
                  <Patch seed={pullRequest.id} />
                  <span className="min-w-0 flex-1">
                    <Link
                      href={`/pull-requests/${pullRequest.id}`}
                      className="block truncate font-bold hover:underline"
                    >
                      {pullRequest.title}
                    </Link>
                    <span className="block truncate text-xs text-muted-foreground">
                      {pullRequest.repository.fullName} #{pullRequest.prNumber}, updated{" "}
                      <RelativeTime value={pullRequest.updatedAt} />
                    </span>
                  </span>
                  <PullRequestStatusBadge status={pullRequest.status} />
                </li>
              ))}
            </ul>
          )}
        </QueryList>
      </div>
    </Card>
  );
}
