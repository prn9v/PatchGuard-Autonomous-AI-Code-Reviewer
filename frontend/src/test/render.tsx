import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { createQueryClient } from "@/components/shared/providers";
import { Toaster } from "@/components/ui/sonner";

export function renderWithProviders(ui: ReactElement, onUnauthorized: () => void = () => undefined) {
  const queryClient: QueryClient = createQueryClient(onUnauthorized);
  // Keep the real retry rules but do not wait between attempts.
  queryClient.setDefaultOptions({
    queries: { ...queryClient.getDefaultOptions().queries, retryDelay: 0 },
  });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        {ui}
        <Toaster />
      </QueryClientProvider>,
    ),
  };
}
