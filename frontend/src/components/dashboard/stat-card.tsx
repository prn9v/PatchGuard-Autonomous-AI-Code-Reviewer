import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCount } from "@/lib/format";
import type { Page } from "@/types/api";

export function StatCard({
  label,
  href,
  query,
}: {
  label: string;
  href: string;
  query: UseQueryResult<Page<unknown>>;
}) {
  return (
    <Link
      href={href}
      className="rounded-lg border bg-card px-5 py-4 transition-colors outline-none hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <p className="text-sm text-muted-foreground">{label}</p>
      {query.data ? (
        <p className="mt-1 block text-2xl font-semibold tabular-nums">
          {formatCount(query.data.meta.total)}
        </p>
      ) : query.isError ? (
        <p className="mt-2 block text-sm text-destructive">Unavailable</p>
      ) : (
        <Skeleton className="mt-2 h-7 w-12" />
      )}
    </Link>
  );
}
