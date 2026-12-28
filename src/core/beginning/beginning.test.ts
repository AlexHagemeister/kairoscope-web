import { expect, test } from "bun:test";
import { add, BIG_BANG, fromUnixMs, YEAR_SECONDS } from "../time";
import { ageAt } from "./index";

const at = (years: number) => ageAt(add(BIG_BANG, years * YEAR_SECONDS), 1);

test("each time has its name, in order", () => {
  expect(ageAt(BIG_BANG, 1)?.name).toBe("about 13.8 billion years ago");
  expect([1e-6, 1000, 500_000, 2e6, 3e7, 1.7e8, 5e8].map((years) => at(years)?.name)).toEqual([
    "blinding light, everywhere",
    "a glowing fog no light can cross",
    "the fog clears, and light breaks free",
    "the old glow, fading from sight",
    "the long dark, before any star",
    "somewhere in here, the dark ends",
    "galaxies gather and grow",
  ]);
});

test("a name is gone by the time the next one comes, and all are gone after a billion years", () => {
  let last = at(1e-7)!;
  for (let years = 1e-7; years < 1e9; years *= 1.004) {
    const age = at(years)!;
    if (age.name !== last.name) expect(Math.max(age.strength, last.strength)).toBeLessThan(0.05);
    last = age;
  }
  expect(last.strength).toBeLessThan(0.05);
  expect(at(1e9 + 1)).toBeNull();
  expect(ageAt(fromUnixMs(Date.parse("2026-12-27T20:00:00Z")), 1 / 60)).toBeNull();
});
