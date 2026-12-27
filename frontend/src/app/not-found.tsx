import Link from "next/link";
import { Cloth } from "@/components/cloth/cloth";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="dark relative grid min-h-svh place-content-center justify-items-center gap-6 overflow-hidden bg-background px-4 text-center text-foreground">
      <Cloth seed="404" className="absolute inset-0 size-full text-thread/25" />
      <div className="sewn relative grid -rotate-1 justify-items-center gap-6 rounded-lg bg-card px-8 py-12 sm:px-14">
        <h1 className="font-display text-3xl leading-tight text-balance">This page does not exist</h1>
        <Button asChild>
          <Link href="/dashboard">Go to the dashboard</Link>
        </Button>
      </div>
    </main>
  );
}
