"use client";

import Link from "next/link";
import { LatestPullRequests } from "@/components/dashboard/latest-pull-requests";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { StatCard } from "@/components/dashboard/stat-card";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useDashboardStats } from "@/hooks/use-dashboard-stats";

export function DashboardView() {
  const { repositories, pullRequests, completed, pending, awaitingApproval } = useDashboardStats();
  return (
    <div className="arrive grid grid-cols-1 gap-6">
      <PageHeader title="Dashboard" />
      {repositories.data?.meta.total === 0 && (
        <Card>
          <CardHeader className="flex-wrap items-center">
            <div>
              <CardTitle>Connect your first repository</CardTitle>
              <CardDescription>
                Install the PatchGuard GitHub App to start following pull requests.
              </CardDescription>
            </div>
            <Button asChild size="sm">
              <Link href="/settings">Connect GitHub</Link>
            </Button>
          </CardHeader>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        <StatCard
          lead
          label="Awaiting approval"
          href="/pull-requests?review=AWAITING_APPROVAL"
          query={awaitingApproval}
        />
        <StatCard label="Repositories" href="/repositories" query={repositories} />
        <StatCard label="Pull requests" href="/pull-requests" query={pullRequests} />
        <StatCard label="Reviews completed" href="/pull-requests?review=COMPLETED" query={completed} />
        <StatCard label="Reviews pending" href="/pull-requests?review=PENDING" query={pending} />
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <LatestPullRequests />
        <RecentActivity />
      </div>
    </div>
  );
}
