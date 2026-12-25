"use client";

import { CircleCheckIcon, ClockIcon, type LucideIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCompleteGithubConnection } from "@/hooks/use-github";
import { plural } from "@/lib/format";

export function GithubCallback() {
  const searchParams = useSearchParams();
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const connection = useCompleteGithubConnection(code, state);

  if (searchParams.get("setup_action") === "request") {
    return (
      <Result icon={ClockIcon} title="Waiting for approval">
        An owner of the GitHub organization has to approve the installation. Come back and refresh
        your access after that.
      </Result>
    );
  }
  if (searchParams.get("error")) {
    return (
      <Result icon={TriangleAlertIcon} title="GitHub was not connected">
        The request was cancelled on GitHub. You can start again from Settings.
      </Result>
    );
  }
  if (!code || !state) {
    return (
      <Result icon={TriangleAlertIcon} title="GitHub was not connected">
        GitHub did not send the details needed to confirm your account. Go to Settings and choose
        “The app is already installed” or “Refresh my access”.
      </Result>
    );
  }
  if (connection.isError) {
    return (
      <Result icon={TriangleAlertIcon} title="GitHub was not connected">
        {connection.error.message}
      </Result>
    );
  }
  if (!connection.data) {
    return (
      <p role="status" className="py-24 text-center text-sm text-muted-foreground">
        Importing your repositories from GitHub
      </p>
    );
  }
  const { githubLogin, repositoryCount } = connection.data;
  return (
    <Result
      icon={CircleCheckIcon}
      title={`Connected as ${githubLogin}`}
      action={
        <Button asChild size="sm">
          <Link href="/repositories">View repositories</Link>
        </Button>
      }
    >
      {repositoryCount === 0
        ? "The app cannot read any of your repositories yet. Install it on at least one."
        : `PatchGuard now follows ${plural(repositoryCount, "repository", "repositories")} you can read. Pull requests appear when they are next opened or updated.`}
    </Result>
  );
}

function Result({
  icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card>
      <EmptyState
        icon={icon}
        title={title}
        action={
          action ?? (
            <Button asChild variant="outline" size="sm">
              <Link href="/settings">Back to Settings</Link>
            </Button>
          )
        }
      >
        {children}
      </EmptyState>
    </Card>
  );
}
