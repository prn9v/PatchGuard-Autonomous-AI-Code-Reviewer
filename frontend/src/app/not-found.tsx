import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid min-h-svh place-content-center justify-items-center gap-4 px-4 text-center">
      <h1 className="text-lg font-semibold">This page does not exist</h1>
      <Button asChild variant="outline" size="sm">
        <Link href="/dashboard">Go to the dashboard</Link>
      </Button>
    </main>
  );
}
