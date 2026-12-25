import { expect, it } from "vitest";
import { safeNextPath } from "@/lib/redirect";

it("keeps paths on this site", () => {
  expect(safeNextPath("/pull-requests?review=PENDING")).toBe("/pull-requests?review=PENDING");
});

it.each([null, "", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)"])(
  "falls back to the dashboard for %j",
  (next) => {
    expect(safeNextPath(next)).toBe("/dashboard");
  },
);
