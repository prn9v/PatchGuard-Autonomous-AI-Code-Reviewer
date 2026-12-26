"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useCancelReview, useStartReview } from "@/hooks/use-reviews";
import type { Review } from "@/types/api";

export function ReviewActions({ review }: { review: Review }) {
  const [confirming, setConfirming] = useState(false);
  const start = useStartReview();
  const cancel = useCancelReview();
  const onError = (error: Error) => toast.error(error.message);
  const begin = (restart: boolean) => start.mutate({ pullRequestId: review.pullRequest.id, restart }, { onError });

  if (review.status === "PENDING" || review.status === "RUNNING") {
    return (
      <div className="flex gap-2">
        {review.status === "PENDING" && (
          <Button size="sm" disabled={start.isPending} onClick={() => begin(false)}>
            Start now
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate(review.id, { onError })}
        >
          Cancel review
        </Button>
      </div>
    );
  }
  if (review.status === "COMPLETED" || review.status === "AWAITING_APPROVAL") {
    return (
      <>
        <Button variant="outline" size="sm" disabled={start.isPending} onClick={() => setConfirming(true)}>
          Review again
        </Button>
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogTitle>Review this commit again?</AlertDialogTitle>
            <AlertDialogDescription>
              The findings of this review are deleted, and the new investigation uses Gemini tokens again.
            </AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep results</AlertDialogCancel>
              <AlertDialogAction onClick={() => begin(true)}>Review again</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    );
  }
  return (
    <Button size="sm" disabled={start.isPending} onClick={() => begin(false)}>
      Continue review
    </Button>
  );
}
