"use client";

import { FolderGit2Icon, SearchXIcon } from "lucide-react";
import Link from "next/link";
import { useCallback } from "react";
import { RepositoryTable } from "@/components/repositories/repository-table";
import { FilterSelect } from "@/components/shared/filter-select";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { QueryList } from "@/components/shared/query-view";
import { SearchInput } from "@/components/shared/search-input";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { oneOf, useListParams } from "@/hooks/use-list-params";
import { usePageSize } from "@/hooks/use-page-size";
import { useRepositories } from "@/hooks/use-repositories";

const ACTIVE_OPTIONS = [
  { value: "true", label: "Active" },
  { value: "false", label: "Inactive" },
];

export function RepositoriesView() {
  const { searchParams, page, setParams } = useListParams();
  const [pageSize] = usePageSize();
  const search = searchParams.get("search") ?? "";
  const active = oneOf(searchParams.get("active"), ["true", "false"]);
  const query = useRepositories({
    page,
    pageSize,
    search: search || undefined,
    isActive: active === undefined ? undefined : active === "true",
  });
  const onSearch = useCallback((value: string) => setParams({ search: value }), [setParams]);

  return (
    <div className="arrive grid grid-cols-1 gap-6">
      <PageHeader
        title="Repositories"
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/settings">Add repositories</Link>
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput label="Search repositories" value={search} onChange={onSearch} />
        <FilterSelect
          label="Activity"
          allLabel="All"
          value={active}
          options={ACTIVE_OPTIONS}
          onChange={(value) => setParams({ active: value })}
        />
      </div>
      <Card>
        <QueryList
          query={query}
          empty={
            search || active ? (
              <EmptyState icon={SearchXIcon} title="No repositories match">
                Change the search or the filter to see more.
              </EmptyState>
            ) : (
              <NoRepositories />
            )
          }
        >
          {({ data, meta }) => (
            <>
              {data.length > 0 && <RepositoryTable repositories={data} />}
              <Pagination meta={meta} onPage={(next) => setParams({ page: next })} />
            </>
          )}
        </QueryList>
      </Card>
    </div>
  );
}

function NoRepositories() {
  return (
    <EmptyState
      icon={FolderGit2Icon}
      title="No repositories connected"
      action={
        <Button asChild size="sm">
          <Link href="/settings">Connect GitHub</Link>
        </Button>
      }
    >
      Install the PatchGuard GitHub App and choose the repositories it should follow.
    </EmptyState>
  );
}
