import { CELL, hitomezashi } from "@/lib/cloth";
import { cn } from "@/lib/utils";

/** A stitched pattern that fills its box. Decoration only, so screen readers skip it. */
export function Cloth({
  seed,
  columns = 41,
  rows = 41,
  strokeWidth = 1.6,
  className,
}: {
  seed: string;
  columns?: number;
  rows?: number;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden
      viewBox={`-2 -2 ${columns * CELL + 4} ${rows * CELL + 4}`}
      preserveAspectRatio="xMidYMid slice"
      className={cn("pointer-events-none", className)}
    >
      <path d={hitomezashi(seed, columns, rows)} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" />
    </svg>
  );
}

/** The small patch beside a pull request or a review. Its pattern comes from the seed, for example a commit. */
export function Patch({ seed, className }: { seed: string; className?: string }) {
  return (
    <span aria-hidden className={cn("block size-9 shrink-0 rounded-sm bg-indigo p-1 text-thread", className)}>
      <Cloth seed={seed} columns={7} rows={7} strokeWidth={2.2} className="size-full" />
    </span>
  );
}
