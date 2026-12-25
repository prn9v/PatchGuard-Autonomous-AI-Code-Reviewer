import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, vi } from "vitest";
import { navigation } from "@/test/navigation";
import { server } from "@/test/server";

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const { navigation: nav } = await import("@/test/navigation");
  return {
    useRouter: () => nav.router,
    usePathname: () => useSyncExternalStore(nav.subscribe, () => nav.url.pathname),
    useSearchParams: () => useSyncExternalStore(nav.subscribe, () => nav.url.searchParams),
  };
});

// Browser features that jsdom lacks and Radix UI calls.
if (typeof Element !== "undefined") {
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
}
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  navigation.go("/");
});
afterAll(() => server.close());
