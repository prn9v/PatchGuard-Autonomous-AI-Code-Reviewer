"use client";

import { WrenchIcon } from "lucide-react";
import { toast } from "sonner";
import { DiffLines } from "@/components/pull-requests/file-diff";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useApproval, useDecision, usePatchDecision, usePatches } from "@/hooks/use-reviews";
import { PATCH_STATUS } from "@/lib/review-labels";
import type { SuggestedPatch } from "@/types/api";

export function PatchesPanel({ reviewId }: { reviewId: string }) {
  const query = usePatches(reviewId);
  const { data: approval } = useApproval(reviewId);
  const decision = useDecision(reviewId);
  const current = approval?.canDecide ? approval.current : null;
  if (!query.data) {
    return (
      <Card>{query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <RowsSkeleton rows={3} />}</Card>
    );
  }
  if (query.data.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={WrenchIcon}
          title="No fixes were suggested"
          action={
            current && (
              <Button
                size="sm"
                disabled={decision.isPending}
                onClick={() =>
                  decision.mutate(
                    { approvalId: current.id, action: "PATCHES" },
                    { onError: (error) => toast.error(error.message) },
                  )
                }
              >
                Suggest fixes
              </Button>
            )
          }
        >
          Gemini can write fixes for the findings. PatchGuard checks that each one applies, and never changes your branch.
        </EmptyState>
      </Card>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4">
      <p className="max-w-prose text-sm text-muted-foreground">
        An approved fix is added to the review as a suggestion. PatchGuard never changes your branch.
      </p>
      {query.data.map((patch) => (
        <Patch key={patch.id} reviewId={reviewId} patch={patch} open={current !== null} />
      ))}
    </div>
  );
}

function Patch({ reviewId, patch, open }: { reviewId: string; patch: SuggestedPatch; open: boolean }) {
  const { mutate, isPending } = usePatchDecision(reviewId);
  const status = PATCH_STATUS[patch.status];
  const decide = (action: "approve" | "reject") =>
    mutate({ patchId: patch.id, action }, { onError: (error) => toast.error(error.message) });
  return (
    <Card className="overflow-hidden">
      <article aria-label={`Fix for ${patch.findingTitle}`}>
        <header className="grid gap-2 px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="min-w-0 text-sm font-semibold break-words">{patch.findingTitle}</h3>
            <Badge variant={status.variant}>{status.label}</Badge>
          </div>
          <code className="text-xs break-all text-muted-foreground">
            {patch.filePath}:{patch.startLine === patch.endLine ? patch.startLine : `${patch.startLine}–${patch.endLine}`}
          </code>
          {patch.explanation && <p className="max-w-prose text-sm leading-6 break-words">{patch.explanation}</p>}
          {patch.failureReason && (
            <p className="rounded-md bg-muted px-4 py-3 text-sm break-words">{patch.failureReason}</p>
          )}
        </header>
        {patch.unifiedDiff && (
          <>
            <div className="grid grid-cols-1 border-t md:grid-cols-2 md:divide-x">
              <Code label="Original code">{patch.originalCode}</Code>
              <Code label="Suggested code">{patch.suggestedCode}</Code>
            </div>
            <p className="border-t px-5 py-2 text-xs font-medium text-muted-foreground">Unified diff</p>
            <DiffLines diff={patch.unifiedDiff.slice(patch.unifiedDiff.indexOf("@@")).trimEnd()} className="border-t" />
          </>
        )}
        {open && patch.status !== "INVALID" && (
          <footer className="flex gap-2 border-t px-5 py-3">
            <Button size="sm" disabled={isPending || patch.status === "APPROVED"} onClick={() => decide("approve")}>
              Approve fix
            </Button>
            <Button variant="outline" size="sm" disabled={isPending || patch.status === "REJECTED"} onClick={() => decide("reject")}>
              Reject fix
            </Button>
          </footer>
        )}
      </article>
    </Card>
  );
}

function Code({ label, children }: { label: string; children: string }) {
  return (
    <section aria-label={label} className="min-w-0">
      <h4 className="px-5 pt-3 text-xs font-medium text-muted-foreground">{label}</h4>
      <pre className="overflow-x-auto px-5 py-3 font-mono text-xs leading-5">{children || "(removed)"}</pre>
    </section>
  );
}
