// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

const visit = (path: string, cookie?: string) =>
  proxy(new NextRequest(`http://localhost:3000${path}`, { headers: cookie ? { cookie } : {} }));

afterEach(() => vi.unstubAllEnvs());

it("sends visitors without a session to sign in and remembers the page", () => {
  const response = visit("/pull-requests?review=PENDING");
  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe(
    "http://localhost:3000/login?next=%2Fpull-requests%3Freview%3DPENDING",
  );
});

it("lets visitors with a session cookie through", () => {
  expect(visit("/dashboard", "patchguard_token=x").headers.get("x-middleware-next")).toBe("1");
});

it("protects investigations", () => {
  expect(config.matcher).toContain("/reviews/:path*");
});

it("forwards API calls to the backend without a session check", () => {
  vi.stubEnv("API_URL", "http://backend:4000");
  expect(visit("/api/auth/login?x=1").headers.get("x-middleware-rewrite")).toBe(
    "http://backend:4000/api/auth/login?x=1",
  );
});
