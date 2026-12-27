import Link from "next/link";
import { Cloth } from "@/components/cloth/cloth";
import { StartButton } from "@/components/landing/site-header";
import { Logo } from "@/components/shared/logo";

const SOURCE = "https://github.com/prn9v/PatchGuard-Autonomous-AI-Code-Reviewer";

export function Closing({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="dark bg-background text-foreground">
      <section className="relative overflow-hidden">
        <Cloth seed="closing" columns={81} rows={31} className="absolute inset-0 size-full text-thread/45 mask-b-from-10% mask-b-to-70%" />
        <div className="relative mx-auto grid max-w-[88rem] justify-items-start gap-8 px-5 pt-56 pb-24 md:px-10 md:pt-72">
          <h2 className="max-w-4xl font-display text-[clamp(2.2rem,5.6vw,5rem)] leading-[1.04] text-balance">
            Try it on your next pull request
          </h2>
          <StartButton signedIn={signedIn} />
        </div>
      </section>
      <footer className="border-t">
        <div className="mx-auto flex max-w-[88rem] flex-wrap items-center justify-between gap-6 px-5 py-8 text-sm text-muted-foreground md:px-10">
          <Logo className="text-foreground" />
          <nav aria-label="Footer" className="flex gap-6">
            <a href={SOURCE} className="hover:text-foreground hover:underline">
              Source code
            </a>
            <Link href={signedIn ? "/dashboard" : "/login"} className="hover:text-foreground hover:underline">
              {signedIn ? "Dashboard" : "Sign in"}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
