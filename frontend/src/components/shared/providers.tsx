"use client";

import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { type ReactNode, useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { ApiError } from "@/lib/api";

const MAX_RETRIES = 2;

export function createQueryClient(onUnauthorized: () => void): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        retry: (count, error) => {
          // A 4xx answer stays the same however often it is requested.
          const status = error instanceof ApiError ? error.status : undefined;
          return count < MAX_RETRIES && (status === undefined || status >= 500);
        },
      },
    },
  });
}

/** A full page load, so that no data of the expired session stays in memory. */
function goToLogin() {
  const { pathname, search } = window.location;
  if (pathname === "/login" || pathname === "/register") return;
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?${new URLSearchParams({ next: `${pathname}${search}` })}`);
}

export function Providers({ children, nonce }: { children: ReactNode; nonce?: string }) {
  const [queryClient] = useState(() => createQueryClient(goToLogin));
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange nonce={nonce}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      <Toaster />
    </ThemeProvider>
  );
}
