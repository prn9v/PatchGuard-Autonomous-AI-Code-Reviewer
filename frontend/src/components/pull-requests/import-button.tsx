"use client";

import { RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useImportPullRequests } from "@/hooks/use-pull-requests";
import { plural } from "@/lib/format";
import type { ImportResult } from "@/types/api";

export function ImportButton() {
  const load = useImportPullRequests();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={load.isPending}
      onClick={() => load.mutate(undefined, { onSuccess: report, onError: (error) => toast.error(error.message) })}
    >
      <RefreshCwIcon aria-hidden className={load.isPending ? "motion-safe:animate-spin" : undefined} />
      {load.isPending ? "Checking GitHub" : "Check GitHub now"}
    </Button>
  );
}

function report({ finished, repositories, updated, failed }: ImportResult) {
  if (!finished) {
    toast.info("This takes a while. Pull requests appear here as they are read.");
  } else if (failed.length > 0) {
    toast.error(`GitHub did not let PatchGuard read everything: ${failed.join(", ")}. Check the app's permissions.`);
  } else if (repositories === 0) {
    toast.warning("No repository is connected. Connect one in Settings first.");
  } else if (updated > 0) {
    toast.success(`${plural(updated, "pull request")} updated.`);
  } else {
    toast.success(`Nothing new in ${plural(repositories, "connected repository", "connected repositories")}.`);
  }
}
