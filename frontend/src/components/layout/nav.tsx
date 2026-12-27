"use client";

import {
  ChartLineIcon,
  FlaskConicalIcon,
  FolderGit2Icon,
  GitPullRequestIcon,
  LayoutDashboardIcon,
  type LucideIcon,
  SettingsIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

interface Item {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Other addresses that belong to this section. */
  within?: string[];
}

const ITEMS: Item[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
  { href: "/repositories", label: "Repositories", icon: FolderGit2Icon },
  { href: "/pull-requests", label: "Pull requests", icon: GitPullRequestIcon, within: ["/reviews"] },
  { href: "/analytics", label: "Analytics", icon: ChartLineIcon },
  { href: "/evaluations", label: "Evaluations", icon: FlaskConicalIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

export function Nav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="relative flex flex-1 flex-col gap-1 px-3 py-2">
      {ITEMS.map(({ href, label, icon: Icon, within }) => {
        const active = [href, ...(within ?? [])].some((path) => pathname === path || pathname.startsWith(`${path}/`));
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
              active && "bg-primary font-bold text-primary-foreground hover:bg-primary hover:text-primary-foreground",
            )}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
