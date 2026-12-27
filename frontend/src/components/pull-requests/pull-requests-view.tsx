"use client";

import { GitPullRequestIcon, SearchXIcon } from "lucide-react";
import Link from "next/link";
import { useCallback } from "react";
import { ImportButton } from "@/components/pull-requests/import-button";
import { PullRequestTable } from "@/components/pull-requests/pull-request-table";
import { FilterSelect } from "@/components/shared/filter-select";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { QueryList } from "@/components/shared/query-view";
import { SearchInput } from "@/components/shared/search-input";
import { EmptyState } from "@/components/shared/states";
import { PULL_REQUEST_STATUS, REVIEW_STATUS } from "@/components/shared/status-badges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { oneOf, useListParams } from "@/hooks/use-list-params";
import { usePageSize } from "@/hooks/use-page-size";
import { usePullRequests } from "@/hooks/use-pull-requests";
import { useRepositories } from "@/hooks/use-repositories";
import { PULL_REQUEST_STATUSES, REVIEW_STATUSES } from "@/types/api";

export function PullRequestsView() {
  const { searchParams, page, setParams } = useListParams();
  const [pageSize] = usePageSize();
  const search = searchParams.get("search") ?? "";
  const status = oneOf(searchParams.get("status"), PULL_REQUEST_STATUSES);
  const reviewStatus = oneOf(searchParams.get("review"), REVIEW_STATUSES);
  const repositoryId = searchParams.get("repository") ?? undefined;
  const filtered = Boolean(search || status || reviewStatus || repositoryId);

  const query = usePullRequests({
    page,
    pageSize,
    search: search || undefined,
    status,
    reviewStatus,
    repositoryId,
  });
  const repositories = useRepositories({ pageSize: 100, sortBy: "fullName", sortOrder: "asc" });
  const onSearch = useCallback((value: string) => setParams({ search: value }), [setParams]);
  const clearFilters = () =>
    setParams({ search: undefined, status: undefined, review: undefined, repository: undefined });

  return (
    <div className="arrive grid grid-cols-1 gap-6">
      <PageHeader
        title="Pull requests"
        description="Read from GitHub every few minutes, and at once when a webhook arrives."
        action={<ImportButton />}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput label="Search pull requests" value={search} onChange={onSearch} />
        <FilterSelect
          label="Repository"
          allLabel="All repositories"
          value={repositoryId}
          options={(repositories.data?.data ?? []).map(({ id, fullName }) => ({ value: id, label: fullName }))}
          onChange={(repository) => setParams({ repository })}
        />
        <FilterSelect
          label="Status"
          allLabel="Any status"
          value={status}
          options={PULL_REQUEST_STATUSES.map((value) => ({ value, label: PULL_REQUEST_STATUS[value].label }))}
          onChange={(value) => setParams({ status: value })}
        />
        <FilterSelect
          label="Review status"
          allLabel="Any review"
          value={reviewStatus}
          options={REVIEW_STATUSES.map((value) => ({ value, label: REVIEW_STATUS[value].label }))}
          onChange={(review) => setParams({ review })}
        />
        {filtered && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>
      <Card>
        <QueryList
          query={query}
          rows={8}
          empty={
            filtered ? (
              <EmptyState icon={SearchXIcon} title="No pull requests match">
                Change the search or clear the filters to see more.
              </EmptyState>
            ) : (
              <NoPullRequests />
            )
          }
        >
          {({ data, meta }) => (
            <>
              {data.length > 0 && <PullRequestTable pullRequests={data} />}
              <Pagination meta={meta} onPage={(next) => setParams({ page: next })} />
            </>
          )}
        </QueryList>
      </Card>
    </div>
  );
}

export function NoPullRequests() {
  return (
    <EmptyState
      icon={GitPullRequestIcon}
      title="No pull requests yet"
      action={
        <Button asChild variant="outline" size="sm">
          <Link href="/settings">GitHub settings</Link>
        </Button>
      }
    >
      Open pull requests of your connected repositories appear here. If one is missing, check that its
      repository is connected, then choose “Check GitHub now” on the Pull requests page.
    </EmptyState>
  );
}
