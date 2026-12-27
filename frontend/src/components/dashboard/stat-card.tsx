import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { Cloth } from "@/components/cloth/cloth";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Page } from "@/types/api";

export function StatCard({
  label,
  href,
  query,
  lead = false,
}: {
  label: string;
  href: string;
  query: UseQueryResult<Page<unknown>>;
  /** The number that asks for something. It gets the large piece of cloth. */
  lead?: boolean;
}) {
  const total = query.data?.meta.total;
  return (
    <Link
      href={href}
      className={cn(
        "flex min-w-0 flex-col justify-between gap-3 rounded-lg border bg-card px-5 py-4 text-foreground shadow-[0_1px_0_var(--border)] transition-[border-color,translate] outline-none hover:-translate-y-0.5 hover:border-foreground/40 focus-visible:ring-[3px] focus-visible:ring-ring/50",
        lead && "dark relative col-span-2 min-h-36 overflow-hidden p-6",
        lead && total !== undefined && total > 0 && "sewn",
      )}
    >
      {lead && <Cloth seed="awaiting" columns={31} rows={17} className="absolute inset-y-0 right-0 h-full w-3/5 text-thread/45 mask-l-from-30%" />}
      <p className={cn("relative text-sm text-muted-foreground", lead && "font-bold text-foreground")}>{label}</p>
      {total !== undefined ? (
        <p className={cn("relative font-display leading-none", lead ? "text-6xl" : "text-3xl")}>{formatCount(total)}</p>
      ) : query.isError ? (
        <p className="relative text-sm text-destructive">Unavailable</p>
      ) : (
        <Skeleton className={cn("relative w-12", lead ? "h-14" : "h-7")} />
      )}
    </Link>
  );
}
