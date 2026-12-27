import type { CSSProperties } from "react";
import { Cloth } from "@/components/cloth/cloth";
import { StartButton } from "@/components/landing/site-header";
import { DiffLines } from "@/components/pull-requests/file-diff";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const DIFF = `@@ processPayment
   const payment = await find(id);
-  if (payment.status === 'PAID') return;
   await charge(payment.amount);`;

const after = (milliseconds: number) => ({ "--delay": `${milliseconds}ms` }) as CSSProperties;

export function Hero({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="dark relative overflow-hidden bg-background text-foreground">
      <Cloth
        seed="indigo"
        columns={61}
        rows={45}
        className="lp-weave absolute inset-y-0 right-0 h-full w-full text-thread/42 mask-l-from-25% mask-l-to-75% max-lg:opacity-50 max-lg:mask-t-from-30% lg:w-4/5"
      />
      <div className="relative mx-auto grid max-w-[88rem] items-center gap-x-10 gap-y-16 px-5 pt-14 pb-24 md:px-10 lg:min-h-[calc(100svh-4rem)] lg:grid-cols-[1.25fr_1fr] lg:py-16">
        <div>
          <h1 className="lp-enter font-display text-[clamp(2.6rem,6.3vw,6rem)] leading-[1.02] text-balance">
            Find the tear before you merge.
          </h1>
          <p className="lp-enter mt-7 max-w-[34rem] text-lg leading-8 text-foreground/90" style={after(120)}>
            PatchGuard investigates every new commit on your GitHub pull requests, tests what it suspects, and asks you
            before it posts a word.
          </p>
          <div className="lp-enter mt-9 flex flex-wrap gap-3" style={after(240)}>
            <StartButton signedIn={signedIn} />
            <Button asChild variant="outline" size="lg">
              <a href="#how">Follow one finding</a>
            </Button>
          </div>
        </div>
        <SewnPatch />
      </div>
    </section>
  );
}

/** A finding, sewn over the hole that the diff made. */
function SewnPatch() {
  return (
    <div className="relative mx-auto w-full max-w-[33rem] lg:mx-0">
      <Tear />
      <figure className="light lp-lay relative rotate-[-2.5deg] rounded-md bg-card p-8 text-foreground shadow-[0_24px_50px_-18px_oklch(0.1_0.05_258/0.75)] sm:p-9">
        {["top", "right", "bottom", "left"].map((side) => (
          <span key={side} aria-hidden className="lp-side" data-side={side} />
        ))}
        <Needle />
        <figcaption className="flex items-center justify-between gap-4 font-mono text-xs text-muted-foreground">
          <span className="truncate">src/payments/payment.service.js</span>
          <span className="shrink-0">Example</span>
        </figcaption>
        <DiffLines diff={DIFF} className="mt-3 rounded-sm border sm:text-[0.8rem] sm:leading-6" />
        <div className="mt-6 flex flex-wrap gap-2">
          <Badge variant="destructive">High</Badge>
          <Badge>Payment state</Badge>
        </div>
        <p className="mt-3 text-2xl leading-tight font-extrabold text-balance">A payment can be charged twice</p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          The check for paid orders is gone, so a second call charges again. Nothing is on GitHub yet. This waits for
          your decision.
        </p>
      </figure>
    </div>
  );
}

const Tear = () => (
  <svg aria-hidden viewBox="0 0 560 640" className="absolute top-1/2 left-1/2 h-[150%] w-[118%] -translate-x-1/2 -translate-y-1/2 max-lg:h-[125%]">
    <path
      d="M352 6L338 44L356 62L330 104L352 128L420 200L470 330L430 450L300 520L262 552L276 578L238 602L226 636L214 596L232 574L206 548L150 470L96 330L140 190L262 126L300 92L292 62L326 40Z"
      className="fill-[oklch(0.15_0.045_260)]"
    />
    <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="text-thread/75">
      <path d="M338 44c-14 2-22 10-38 6M330 104c12 6 26 2 40 10M292 62c-12-2-18 6-32 4M356 62c10-4 18 0 28-6M300 92c-14 6-24 2-36 10M262 552c14 0 22 10 38 6M276 578c12-2 18 6 30 4M232 574c-14-4-24 4-38 0M214 596c-10 4-18 0-28 6M206 548c-10-6-22-2-34-10" />
    </g>
  </svg>
);

const Needle = () => (
  <svg aria-hidden viewBox="0 0 64 10" className="lp-needle">
    <path d="M0 5C8 1 20 1.5 64 5C20 8.5 8 9 0 5Z" className="fill-[oklch(0.62_0.03_245)]" />
    <path d="M5 5h9" strokeWidth="1.8" strokeLinecap="round" className="stroke-card" />
  </svg>
);
