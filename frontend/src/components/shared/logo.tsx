import { cn } from "@/lib/utils";

/** A patch, sewn on with a tick. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className={cn("size-7", className)}>
      <g transform="rotate(-7 16 16)">
        <rect x="3" y="3" width="26" height="26" rx="4" className="fill-primary" />
        <g fill="none" className="stroke-primary-foreground" strokeLinecap="round">
          <rect x="6.5" y="6.5" width="19" height="19" rx="1.5" strokeWidth="1.5" strokeDasharray="3 3.33" />
          <path d="M11.5 16.5l3.2 3.2 6-7" strokeWidth="2.6" strokeLinejoin="round" />
        </g>
      </g>
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5 font-display text-lg leading-none", className)}>
      <LogoMark />
      PatchGuard
    </span>
  );
}
