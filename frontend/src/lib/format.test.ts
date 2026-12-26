import { expect, it } from "vitest";
import { formatDuration, formatRelative, plural } from "@/lib/format";

it.each([
  [10, "just now"],
  [90, "1 minute ago"],
  [7_200, "2 hours ago"],
  [86_400, "yesterday"],
  [1_209_600, "2 weeks ago"],
])("formats %i seconds ago", (seconds, expected) => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  expect(formatRelative(new Date(now - seconds * 1000).toISOString(), now)).toBe(expected);
});

it("chooses singular and plural", () => {
  expect(plural(1, "repository", "repositories")).toBe("1 repository");
  expect(plural(1200, "commit")).toBe("1,200 commits");
});

it.each([
  [420, "420 ms"],
  [2_500, "2.5 s"],
  [59_980, "1 min 0 s"],
  [90_000, "1 min 30 s"],
])("formats a duration of %i ms", (milliseconds, expected) => {
  expect(formatDuration(milliseconds)).toBe(expected);
});
