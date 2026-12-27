import { expect, it } from "vitest";
import { bitsOf, hitomezashi } from "@/lib/cloth";

it("draws the same cloth for the same commit and another one for the next", () => {
  expect(hitomezashi("58002a2", 9, 9)).toBe(hitomezashi("58002a2", 9, 9));
  expect(hitomezashi("58002a2", 9, 9)).not.toBe(hitomezashi("58002a3", 9, 9));
});

it("mixes over and under stitches, also for an empty seed", () => {
  for (const seed of ["", "a", "58002a2"]) {
    const bits = bitsOf(seed, 64);
    expect(bits).toContain(true);
    expect(bits).toContain(false);
  }
});
