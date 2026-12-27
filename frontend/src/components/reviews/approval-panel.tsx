"use client";

import { UserCheckIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { DecisionDialog, type DecisionQuestion } from "@/components/reviews/decision-dialog";
import { FindingEditForm } from "@/components/reviews/finding-edit-form";
import { FindingItem } from "@/components/reviews/findings-panel";
import { QueryList } from "@/components/shared/query-view";
import { RelativeTime } from "@/components/shared/relative-time";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isActive, useApproval, useDecision, useFindings } from "@/hooks/use-reviews";
import { formatDateTime } from "@/lib/format";
import { APPROVAL } from "@/lib/review-labels";
import type { Decision } from "@/services/reviews.service";
import type { ApprovalRequest, ApprovalState, Finding, ReviewStatus } from "@/types/api";

type DecisionBody = Decision extends infer D ? (D extends Decision ? Omit<D, "approvalId"> : never) : never;

export function ApprovalPanel({ reviewId, reviewStatus }: { reviewId: string; reviewStatus: ReviewStatus }) {
  const approval = useApproval(reviewId);
  if (approval.isError && !approval.data) {
    return (
      <Card>
        <ErrorState error={approval.error} onRetry={() => void approval.refetch()} />
      </Card>
    );
  }
  if (!approval.data) {
    return (
      <Card>
        <RowsSkeleton rows={3} />
      </Card>
    );
  }
  const { current, history } = approval.data;
  const decided = history.filter(({ status }) => status !== "PENDING");
  return (
    <div className="grid grid-cols-1 gap-4">
      {current ? (
        <OpenRequest key={current.id} reviewId={reviewId} reviewStatus={reviewStatus} state={approval.data} request={current} />
      ) : (
        <Card>
          <EmptyState icon={UserCheckIcon} title="No decision is needed">
            {isActive(reviewStatus)
              ? "PatchGuard is working. It asks here before anything is published."
              : "PatchGuard asks here when a review has findings to publish."}
          </EmptyState>
        </Card>
      )}
      {decided.length > 0 && <History requests={decided} />}
    </div>
  );
}

function OpenRequest({
  reviewId,
  reviewStatus,
  state,
  request,
}: {
  reviewId: string;
  reviewStatus: ReviewStatus;
  state: ApprovalState;
  request: ApprovalRequest;
}) {
  const [question, setQuestion] = useState<DecisionQuestion | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const findings = useFindings(reviewId, reviewStatus, { status: "ACCEPTED", page: 1, pageSize: 100 });
  const decision = useDecision(reviewId);
  const disabled = !state.canDecide || decision.isPending;

  const send = (body: DecisionBody, done: string) =>
    decision.mutate(
      { approvalId: request.id, ...body },
      {
        onSuccess: () => toast.success(done),
        onError: (error) => toast.error(error.message),
      },
    );
  const investigate = (finding?: Finding) =>
    setQuestion({
      title: finding ? "Investigate this finding again?" : "Investigate all findings again?",
      description: "The current version is replaced by the result. This uses Gemini tokens. You decide again afterwards.",
      action: "Investigate again",
      note: { label: "What should it look at?", minLength: 5 },
      onConfirm: (note) =>
        send(
          { action: "REINVESTIGATE", note, ...(finding ? { findingIds: [finding.id] } : {}) },
          "PatchGuard investigates again",
        ),
    });

  return (
    <>
      <Card className="dark sewn relative overflow-hidden p-2 shadow-none">
        <CardHeader>
          <div>
            <CardTitle className="font-display text-xl">This review waits for your decision</CardTitle>
            <CardDescription>
              Nothing is on GitHub yet. Check the findings below and the text under Publication. Without a decision, it closes unpublished on{" "}
              <time dateTime={request.expiresAt}>{formatDateTime(request.expiresAt)}</time>.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3">
          {state.reason && <p className="rounded-md bg-muted px-4 py-3 text-sm">{state.reason}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={disabled}
              onClick={() =>
                setQuestion({
                  title: "Publish this review on GitHub?",
                  description:
                    "PatchGuard posts it as a comment on the pull request. It does not approve or block the pull request, and it changes no code.",
                  action: "Publish review",
                  onConfirm: () => send({ action: "APPROVE" }, "PatchGuard publishes the review"),
                })
              }
            >
              Approve and publish
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => send({ action: "PATCHES" }, "Gemini writes fixes")}
            >
              Suggest fixes
            </Button>
            <Button variant="outline" size="sm" disabled={disabled} onClick={() => investigate()}>
              Investigate again
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() =>
                setQuestion({
                  title: "Close this review without publishing?",
                  description: "The findings stay here in PatchGuard. Nothing is posted on GitHub.",
                  action: "Reject review",
                  note: { label: "Reason (optional)", minLength: 0 },
                  onConfirm: (note) =>
                    send({ action: "REJECT", ...(note ? { note } : {}) }, "The review was closed without publishing"),
                })
              }
            >
              Reject
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <QueryList query={findings} rows={3} empty={null}>
          {({ data }) => (
            <ul className="divide-y">
              {data.map((finding) => (
                <li key={finding.id}>
                  <FindingItem finding={finding}>
                    {editing === finding.id ? (
                      <FindingEditForm
                        finding={finding}
                        pending={decision.isPending}
                        error={decision.error?.message ?? null}
                        onCancel={() => setEditing(null)}
                        onSave={(edit) => send({ action: "EDIT", edits: [edit] }, "The finding was changed")}
                      />
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" disabled={disabled} onClick={() => setEditing(finding.id)}>
                          Edit
                        </Button>
                        <Button variant="outline" size="sm" disabled={disabled} onClick={() => investigate(finding)}>
                          Investigate again
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={disabled}
                          onClick={() =>
                            setQuestion({
                              title: "Leave this finding out?",
                              description: "It moves to the rejected findings and is not published.",
                              action: "Leave out",
                              onConfirm: () =>
                                send(
                                  { action: "EDIT", edits: [{ findingId: finding.id, exclude: true }] },
                                  "The finding was left out",
                                ),
                            })
                          }
                        >
                          Leave out
                        </Button>
                      </div>
                    )}
                  </FindingItem>
                </li>
              ))}
            </ul>
          )}
        </QueryList>
      </Card>
      <DecisionDialog question={question} onClose={() => setQuestion(null)} />
    </>
  );
}

function History({ requests }: { requests: ApprovalRequest[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Earlier decisions</CardTitle>
      </CardHeader>
      <ol className="divide-y border-t">
        {requests.map(({ id, status, decidedBy, decidedAt, note, createdAt }) => (
          <li key={id} className="grid gap-1 px-5 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={APPROVAL[status].variant}>{APPROVAL[status].label}</Badge>
              {decidedBy && <span>{decidedBy.name}</span>}
              <span className="ml-auto text-xs text-muted-foreground">
                <RelativeTime value={decidedAt ?? createdAt} />
              </span>
            </div>
            {note && <p className="break-words whitespace-pre-wrap text-muted-foreground">{note}</p>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
