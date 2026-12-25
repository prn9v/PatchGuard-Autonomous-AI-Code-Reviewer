import { Suspense } from "react";
import { Logo } from "@/components/shared/logo";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="grid min-h-svh content-start justify-items-center gap-8 px-4 py-16 sm:content-center">
      <Logo />
      <div className="w-full max-w-sm rounded-lg border bg-card p-6">
        <Suspense>{children}</Suspense>
      </div>
    </main>
  );
}
