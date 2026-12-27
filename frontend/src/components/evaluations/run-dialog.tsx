"use client";

import { useRouter } from "next/navigation";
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
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useRunEvaluation } from "@/hooks/use-evaluations";
import { toApiError } from "@/lib/api";
import { plural } from "@/lib/format";
import { ENGINE, GROUP } from "@/lib/metrics";
import { type Benchmark, BUG_GROUPS, type BugGroup, EVALUATION_ENGINES, type EvaluationEngine } from "@/types/analytics";

const ALL = "ALL";

/** Only for admins, because a run with Gemini costs money. */
export function RunDialog({ benchmark }: { benchmark: Benchmark }) {
  const router = useRouter();
  const run = useRunEvaluation();
  const [open, setOpen] = useState(false);
  const { geminiConfigured, fixtures, model } = benchmark;
  const [engine, setEngine] = useState<EvaluationEngine>(geminiConfigured ? "GEMINI" : "STATIC_RULES");
  const [group, setGroup] = useState<BugGroup | typeof ALL>(ALL);
  const [useJudge, setUseJudge] = useState(false);
  const count = group === ALL ? fixtures.length : fixtures.filter((fixture) => fixture.group === group).length;

  const start = () =>
    run.mutate(
      { engine, groups: group === ALL ? [] : [group], useJudge: useJudge && geminiConfigured },
      {
        onSuccess: ({ id }) => router.push(`/evaluations/${id}`),
        onError: (error) => toast.error(toApiError(error).message),
      },
    );

  return (
    <>
      <Button size="sm" disabled={run.isPending} onClick={() => setOpen(true)}>
        Run evaluation
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>Run the benchmark</AlertDialogTitle>
          <AlertDialogDescription>
            {engine === "GEMINI"
              ? `${model ?? "Gemini"} reviews ${plural(count, "pull request")}. Each one takes several requests, which count towards your Gemini quota and cost.`
              : `The static rules check ${plural(count, "pull request")}. That takes a few seconds and costs nothing.`}
          </AlertDialogDescription>
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="evaluation-engine">Reviewer</Label>
              <Select value={engine} onValueChange={(value) => setEngine(value as EvaluationEngine)}>
                <SelectTrigger id="evaluation-engine">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EVALUATION_ENGINES.map((value) => (
                    <SelectItem key={value} value={value} disabled={value === "GEMINI" && !geminiConfigured}>
                      {ENGINE[value].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!geminiConfigured && <p className="text-sm text-muted-foreground">To evaluate Gemini, set GEMINI_API_KEY and GEMINI_MODEL on the server.</p>}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="evaluation-group">Pull requests</Label>
              <Select value={group} onValueChange={(value) => setGroup(value as BugGroup)}>
                <SelectTrigger id="evaluation-group">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Whole benchmark</SelectItem>
                  {BUG_GROUPS.map((value) => (
                    <SelectItem key={value} value={value}>
                      Only {GROUP[value].toLowerCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {group !== ALL && <p className="text-sm text-muted-foreground">Only runs of the whole benchmark appear in the accuracy charts.</p>}
            </div>
            {engine === "GEMINI" && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={useJudge} onChange={(event) => setUseJudge(event.target.checked)} />
                <span>
                  Let Gemini decide unclear matches
                  <span className="block text-muted-foreground">It is tested on labelled examples first, and its decisions are marked.</span>
                </span>
              </label>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction onClick={start}>Start</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
