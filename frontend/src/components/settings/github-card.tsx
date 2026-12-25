"use client";

import { toast } from "sonner";
import { ErrorState, RowsSkeleton } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useGithubStatus, useOpenGithub } from "@/hooks/use-github";
import { plural } from "@/lib/format";
import type { GithubStatus } from "@/types/api";

export function GithubCard() {
  const { data: status, error, refetch } = useGithubStatus();
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>GitHub</CardTitle>
          <CardDescription>
            PatchGuard reads pull requests through a GitHub App. You see only repositories that your
            own GitHub account can read.
          </CardDescription>
        </div>
        {status && (
          <Badge variant={status.connected ? "success" : "neutral"}>
            {status.connected ? "Connected" : "Not connected"}
          </Badge>
        )}
      </CardHeader>
      {status ? (
        <Connection status={status} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <RowsSkeleton rows={2} />
      )}
    </Card>
  );
}

function Connection({ status }: { status: GithubStatus }) {
  const open = useOpenGithub();
  const go = (target: "installUrl" | "authorizeUrl") =>
    open.mutate(target, { onError: (error) => toast.error(error.message) });

  if (!status.configured) {
    return (
      <CardContent>
        <p className="max-w-prose rounded-md bg-muted px-4 py-3 text-sm">
          This server has no GitHub App credentials yet. Add the <code>GITHUB_*</code> settings
          described in <code>docs/github-app.md</code> and restart the backend.
        </p>
      </CardContent>
    );
  }
  return (
    <CardContent className="grid gap-4">
      {status.installations.length > 0 && (
        <ul className="divide-y rounded-md border">
          {status.installations.map((installation) => (
            <li
              key={installation.installationId}
              className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
            >
              <span className="font-medium">{installation.accountLogin}</span>
              <span className="text-muted-foreground">
                {installation.suspended
                  ? "Suspended on GitHub"
                  : plural(installation.repositoryCount, "repository", "repositories")}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={open.isPending} onClick={() => go("installUrl")}>
          {status.installations.length > 0 ? "Choose repositories" : "Install the GitHub App"}
        </Button>
        <Button variant="outline" size="sm" disabled={open.isPending} onClick={() => go("authorizeUrl")}>
          {status.connected ? "Refresh my access" : "The app is already installed"}
        </Button>
      </div>
    </CardContent>
  );
}
