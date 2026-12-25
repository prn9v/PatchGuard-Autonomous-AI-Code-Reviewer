import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { RelativeTime } from "@/components/shared/relative-time";
import { PullRequestStatusBadge, ReviewStatusBadge } from "@/components/shared/status-badges";
import { Avatar } from "@/components/ui/avatar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PullRequest } from "@/types/api";

export function Branches({ source, target }: { source: string; target: string }) {
  return (
    <span className="flex max-w-full items-center gap-1.5 font-mono text-xs text-muted-foreground">
      <span className="truncate" title={source}>
        {source}
      </span>
      <ArrowRightIcon aria-label="into" className="size-3 shrink-0" />
      <span className="max-w-24 shrink-0 truncate" title={target}>
        {target}
      </span>
    </span>
  );
}

export function PullRequestTable({ pullRequests }: { pullRequests: PullRequest[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Pull request</TableHead>
          <TableHead>Author</TableHead>
          <TableHead>Branches</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Review</TableHead>
          <TableHead className="text-right">Updated</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pullRequests.map((pullRequest) => (
          <TableRow key={pullRequest.id}>
            <TableCell className="max-w-72 min-w-56">
              <Link
                href={`/pull-requests/${pullRequest.id}`}
                className="block truncate rounded-sm font-medium outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                title={pullRequest.title}
              >
                {pullRequest.title}
              </Link>
              <span className="block truncate text-xs text-muted-foreground">
                {pullRequest.repository.fullName} #{pullRequest.prNumber}
              </span>
            </TableCell>
            <TableCell>
              <span className="flex items-center gap-2 whitespace-nowrap">
                <Avatar name={pullRequest.author} src={pullRequest.authorAvatarUrl} className="size-5" />
                {pullRequest.author}
              </span>
            </TableCell>
            <TableCell className="max-w-52">
              <Branches source={pullRequest.sourceBranch} target={pullRequest.targetBranch} />
            </TableCell>
            <TableCell>
              <PullRequestStatusBadge status={pullRequest.status} />
            </TableCell>
            <TableCell>
              <ReviewStatusBadge status={pullRequest.reviewStatus} />
            </TableCell>
            <TableCell className="text-right text-muted-foreground">
              <RelativeTime value={pullRequest.updatedAt} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
