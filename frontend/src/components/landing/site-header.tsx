import Link from "next/link";
import { Logo } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";

const SECTIONS = [
  { href: "#how", label: "How it works" },
  { href: "#finds", label: "What it looks for" },
  { href: "#limits", label: "What it never does" },
];

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="dark sticky top-0 z-40 border-b bg-background text-foreground">
      <div className="mx-auto flex h-16 max-w-[88rem] items-center gap-8 px-5 md:px-10">
        <Link href="/" className="rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <Logo />
        </Link>
        <nav aria-label="On this page" className="ml-auto hidden gap-7 text-sm font-medium text-muted-foreground lg:flex">
          {SECTIONS.map(({ href, label }) => (
            <a key={href} href={href} className="rounded-sm outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          {signedIn ? (
            <Button asChild>
              <Link href="/dashboard">Open dashboard</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost">
                <Link href="/login">Sign in</Link>
              </Button>
              <Button asChild className="hidden sm:inline-flex">
                <Link href="/register">Create account</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function StartButton({ signedIn }: { signedIn: boolean }) {
  return (
    <Button asChild size="lg">
      {signedIn ? <Link href="/dashboard">Open dashboard</Link> : <Link href="/register">Create account</Link>}
    </Button>
  );
}
