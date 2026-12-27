"use client";

import { useState } from "react";
import { Cloth } from "@/components/cloth/cloth";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const EXAMPLE = "e1edf3a";

/** The same drawing that stands beside each review in the dashboard, to try out. */
export function CommitCloth() {
  const [commit, setCommit] = useState(EXAMPLE);
  return (
    <section className="light overflow-hidden bg-background text-foreground">
      <div className="mx-auto grid max-w-[88rem] items-center gap-x-20 gap-y-12 px-5 py-24 md:px-10 md:py-32 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-[clamp(2rem,4.4vw,3.75rem)] leading-[1.06] text-balance">
            Every commit has its own cloth
          </h2>
          <p className="mt-5 max-w-prose text-lg leading-8 text-muted-foreground">
            The hash of a commit decides where each stitch goes over and where it goes under. In the dashboard you
            recognize a review by its pattern before you have read its title.
          </p>
          <div className="mt-8 grid max-w-xs gap-2">
            <Label htmlFor="commit">Try one of your commits</Label>
            <Input
              id="commit"
              className="h-12 font-mono md:text-base"
              maxLength={40}
              spellCheck={false}
              autoComplete="off"
              value={commit}
              onChange={(event) => setCommit(event.target.value)}
            />
          </div>
        </div>
        <div className="relative aspect-square w-full max-w-[34rem] rotate-2 justify-self-center rounded-md bg-indigo p-7 text-thread shadow-[0_24px_50px_-22px_oklch(0.2_0.06_258/0.7)] sm:p-9">
          <Cloth seed={commit.trim().toLowerCase()} columns={25} rows={25} strokeWidth={2} className="size-full" />
        </div>
      </div>
    </section>
  );
}
