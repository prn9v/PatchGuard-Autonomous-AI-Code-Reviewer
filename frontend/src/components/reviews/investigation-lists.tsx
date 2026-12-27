import type { UseQueryResult } from "@tanstack/react-query";
import { FileXIcon, ListChecksIcon } from "lucide-react";
import type { ReactNode } from "react";
import { LineCounts } from "@/components/pull-requests/file-diff";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { RISK_CATEGORY, TASK_STATUS } from "@/lib/review-labels";
import type { Investigation } from "@/types/api";

type InvestigationQuery = UseQueryResult<Investigation>;

function Loaded({ query, children }: { query: InvestigationQuery; children: (data: Investigation) => ReactNode }) {
  return (
    <Card className="overflow-hidden">
      {query.data ? (
        children(query.data)
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <RowsSkeleton />
      )}
    </Card>
  );
}

/** What the planner, the classifier and the critic decided to look into. */
export function TaskList({ query }: { query: InvestigationQuery }) {
  return (
    <Loaded query={query}>
      {({ tasks }) =>
        tasks.length === 0 ? (
          <EmptyState icon={ListChecksIcon} title="No checks planned">
            Possible problems to investigate are listed here once the diff has been read.
          </EmptyState>
        ) : (
          <ul className="divide-y">
            {tasks.map((task) => (
              <li key={task.id} className="flex items-start justify-between gap-4 px-5 py-4 text-sm">
                <div className="min-w-0">
                  <p className="font-medium break-words">{task.taskDescription}</p>
                  <p className="mt-1 break-words text-muted-foreground">{task.reason}</p>
                  <p className="mt-1.5 text-xs break-words text-muted-foreground">
                    {RISK_CATEGORY[task.riskCategory]} in{" "}
                    <code className="break-all">
                      {task.filePath}
                      {task.symbol && ` ${task.symbol}`}
                    </code>
                    {task.iteration > 1 && `, added in round ${task.iteration}`}
                  </p>
                </div>
                <Badge variant={TASK_STATUS[task.status].variant}>{TASK_STATUS[task.status].label}</Badge>
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

export function ChangedFiles({ query }: { query: InvestigationQuery }) {
  return (
    <Loaded query={query}>
      {({ progress }) =>
        !progress || progress.changedFiles.length === 0 ? (
          <EmptyState icon={FileXIcon} title="No files yet">
            Changed files are listed here once the diff has been read.
          </EmptyState>
        ) : (
          <ul className="divide-y">
            {progress.changedFiles.map((file) => (
              <li key={file.filePath} className="flex items-start justify-between gap-4 px-5 py-3 text-sm">
                <div className="min-w-0">
                  <code className="text-xs break-all">{file.filePath}</code>
                  {(file.skipReason || file.routes.length > 0) && (
                    <p className="mt-1 text-xs break-words text-muted-foreground">
                      {file.skipReason ? `Not investigated: ${file.skipReason}` : file.routes.join(", ")}
                    </p>
                  )}
                </div>
                <LineCounts additions={file.additions} deletions={file.deletions} />
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}
