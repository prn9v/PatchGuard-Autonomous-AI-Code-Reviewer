import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One number with its meaning. */
export function MetricTile({ label, value, hint, muted }: { label: string; value: string; hint?: ReactNode; muted?: boolean }) {
  return (
    <div className="rounded-lg border bg-card px-5 py-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>
        <span className={cn("mt-1 block font-semibold", muted ? "py-1 text-base text-muted-foreground" : "text-2xl")}>{value}</span>
        {hint && <span className="mt-1 block text-xs text-pretty text-muted-foreground">{hint}</span>}
      </dd>
    </div>
  );
}

export const MetricGrid = ({ children }: { children: ReactNode }) => (
  <dl className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">{children}</dl>
);
