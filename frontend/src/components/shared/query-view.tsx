import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ErrorState, RowsSkeleton } from "@/components/shared/states";
import type { Page } from "@/types/api";

/** Loading, error and empty handling for a list. Old rows stay visible if a refresh fails. */
export function QueryList<T>({
  query,
  empty,
  children,
  rows,
}: {
  query: UseQueryResult<Page<T>>;
  empty: ReactNode;
  children: (page: Page<T>) => ReactNode;
  rows?: number;
}) {
  if (query.data) return query.data.meta.total === 0 ? empty : children(query.data);
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <RowsSkeleton rows={rows} />;
}
