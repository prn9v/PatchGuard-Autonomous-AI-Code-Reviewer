import Link from "next/link";
import { Suspense } from "react";
import { Cloth } from "@/components/cloth/cloth";
import { Logo } from "@/components/shared/logo";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="grid min-h-svh grid-rows-[auto_1fr] lg:grid-cols-[1.1fr_1fr] lg:grid-rows-1">
      <div className="dark relative flex flex-col justify-between gap-16 overflow-hidden bg-background p-6 text-foreground lg:p-12">
        <Cloth
          seed="sign in"
          columns={35}
          rows={45}
          className="absolute inset-0 size-full text-thread/40 mask-t-from-40% max-lg:opacity-30 motion-safe:animate-in motion-safe:duration-1000 motion-safe:fade-in-0"
        />
        <Link href="/" className="relative w-fit rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <Logo />
        </Link>
        <p className="sewn hidden w-fit max-w-lg -rotate-1 rounded-lg bg-card px-10 py-9 font-display text-4xl leading-[1.15] text-balance lg:block">
          Nothing is posted until you say so.
        </p>
      </div>
      <div className="arrive grid content-start justify-items-center px-5 py-12 lg:content-center">
        <div className="w-full max-w-sm">
          <Suspense>{children}</Suspense>
        </div>
      </div>
    </main>
  );
}
