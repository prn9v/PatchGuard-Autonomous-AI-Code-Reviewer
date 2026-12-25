"use client";

import { BotIcon } from "lucide-react";
import { useState } from "react";
import { Pagination } from "@/components/shared/pagination";
import { QueryList } from "@/components/shared/query-view";
import { RelativeTime } from "@/components/shared/relative-time";
import { EmptyState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useAgentLogs } from "@/hooks/use-reviews";
import { formatCount, formatDuration } from "@/lib/format";
import type { AgentLog } from "@/types/api";

export function AgentHistory({ reviewId }: { reviewId: string }) {
  const [page, setPage] = useState(1);
  const query = useAgentLogs(reviewId, page);
  return (
    <Card>
      <QueryList
        query={query}
        empty={
          <EmptyState icon={BotIcon} title="No agent has finished yet">
            Each step is listed here with its result, time and tokens.
          </EmptyState>
        }
      >
        {({ data, meta }) => (
          <>
            <ol className="divide-y">
              {data.map((log) => (
                <LogEntry key={log.id} log={log} />
              ))}
            </ol>
            {(meta.totalPages > 1 || page > 1) && <Pagination meta={meta} onPage={setPage} />}
          </>
        )}
      </QueryList>
    </Card>
  );
}

function LogEntry({ log }: { log: AgentLog }) {
  const tokens = log.inputTokens + log.outputTokens;
  return (
    <li className="grid gap-1.5 px-5 py-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{log.agentName}</span>
        {log.status === "FAILED" && <Badge variant="destructive">Failed</Badge>}
        <span className="ml-auto text-xs text-muted-foreground">
          <RelativeTime value={log.createdAt} />
        </span>
      </div>
      <p className="break-words whitespace-pre-wrap">{log.outputSummary}</p>
      {log.inputSummary && <p className="text-xs break-words text-muted-foreground">Input: {log.inputSummary}</p>}
      <p className="text-xs text-muted-foreground tabular-nums">
        {formatDuration(log.executionTime)}
        {log.model
          ? `, ${formatCount(tokens)} tokens (${formatCount(log.inputTokens)} in, ${formatCount(log.outputTokens)} out), ${log.model}`
          : ", without Gemini"}
      </p>
    </li>
  );
}
