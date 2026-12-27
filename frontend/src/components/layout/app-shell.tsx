"use client";

import { MenuIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Cloth } from "@/components/cloth/cloth";
import { Nav } from "@/components/layout/nav";
import { UserMenu } from "@/components/layout/user-menu";
import { Logo } from "@/components/shared/logo";
import { ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useCurrentUser } from "@/hooks/use-auth";
import { ApiError } from "@/lib/api";

export function AppShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="min-h-svh md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      <aside className="dark sticky top-0 hidden h-svh flex-col overflow-hidden border-r bg-background text-foreground md:flex">
        <SidebarCloth />
        <Link href="/dashboard" className="relative flex h-18 items-center px-5">
          <Logo />
        </Link>
        <Nav />
        <div className="relative border-t bg-background p-2">
          <UserMenu />
        </div>
      </aside>

      <header className="dark sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background px-3 text-foreground md:hidden">
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Open menu">
              <MenuIcon />
            </Button>
          </SheetTrigger>
          <SheetContent>
            <SidebarCloth />
            <SheetTitle className="relative flex h-14 items-center px-5">
              <Logo />
            </SheetTitle>
            <Nav onNavigate={() => setMenuOpen(false)} />
            <div className="relative border-t bg-background p-2">
              <UserMenu />
            </div>
          </SheetContent>
        </Sheet>
        <Logo />
      </header>

      <main id="main" className="mx-auto w-full max-w-[78rem] px-4 py-7 md:px-10 md:py-10">
        <SessionGate>{children}</SessionGate>
      </main>
    </div>
  );
}

const SidebarCloth = () => (
  <Cloth
    seed="patchguard"
    columns={25}
    rows={41}
    className="absolute inset-x-0 bottom-0 h-3/5 w-full text-thread/14 mask-t-from-20%"
  />
);

/** Renders pages only for a confirmed session. An expired one goes to sign-in. */
function SessionGate({ children }: { children: ReactNode }) {
  const { data: user, error, refetch } = useCurrentUser();
  if (user) return children;
  const expired = error instanceof ApiError && error.status === 401;
  if (error && !expired) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return (
    <p role="status" className="py-24 text-center text-sm text-muted-foreground">
      Loading
    </p>
  );
}
