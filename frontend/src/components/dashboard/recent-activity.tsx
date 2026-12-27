"use client";

import { ActivityIcon } from "lucide-react";
import Link from "next/link";
import { Patch } from "@/components/cloth/cloth";
import { QueryList } from "@/components/shared/query-view";
import { RelativeTime } from "@/components/shared/relative-time";
import { EmptyState } from "@/components/shared/states";
import { ReviewStatusBadge } from "@/components/shared/status-badges";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { useReviews } from "@/hooks/use-reviews";
import { shortSha } from "@/lib/format";

export function RecentActivity() {
  const query = useReviews({ pageSize: 6 });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
      </CardHeader>
      <div className="border-t">
        <QueryList
          query={query}
          empty={
            <EmptyState icon={ActivityIcon} title="Nothing has happened yet">
              Each new commit on an open pull request adds a review here.
            </EmptyState>
          }
        >
          {({ data }) => (
            <ul className="divide-y">
              {data.map(({ id, status, commitSha, createdAt, pullRequest }) => (
                <li key={id} className="flex items-center gap-3.5 px-5 py-3 text-sm">
                  <Patch seed={commitSha} />
                  <span className="min-w-0 flex-1">
                    <Link
                      href={`/reviews/${id}`}
                      className="block truncate font-bold hover:underline"
                    >
                      {pullRequest.title}
                    </Link>
                    <span className="block truncate text-xs text-muted-foreground">
                      Review of <code>{shortSha(commitSha)}</code> requested <RelativeTime value={createdAt} />
                    </span>
                  </span>
                  <ReviewStatusBadge status={status} />
                </li>
              ))}
            </ul>
          )}
        </QueryList>
      </div>
    </Card>
  );
}
