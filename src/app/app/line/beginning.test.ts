import { expect, test } from "bun:test";
import { BIG_BANG, fromUnixMs, YEAR_SECONDS, type View } from "@/core/time";
import { CLOSEST, HOME, viewOf, widest, xOf } from "@/core/view";
import { beginningOf } from "./beginning";

const NOW = fromUnixMs(Date.parse("2026-12-27T20:00:00Z"));
const H = 844;
const atTheStart = (secPerPx: number): View => ({ center: BIG_BANG, secPerPx, width: 390 });

test("in the widest view there is an opening and no fog behind the ruler", () => {
  const view = viewOf({ ...HOME, secPerPx: widest(NOW, 390) }, NOW, 390);
  const { x, fogAt, litAt, openAt } = beginningOf(view, H, "opening");
  expect(x).toBeCloseTo(28, 6);
  expect(fogAt(x + 1)).toBe(0);
  expect(litAt(xOf(NOW, view))).toBe(0);
  expect(openAt(x)).toBeLessThan(3);
  // Tall ticks have all the room they had, by the time they reach the present.
  expect(openAt(xOf(NOW, view)) * 0.8).toBeGreaterThan(72);
});

test("the fog ends 380,000 years on, at any zoom, and is everywhere inside", () => {
  const { x, fogAt } = beginningOf(atTheStart(2000 * YEAR_SECONDS), H, "opening");
  expect(fogAt(x + 100)).toBe(1);
  expect(fogAt(x + 190)).toBeCloseTo(0, 6);
  for (const zoom of [CLOSEST, 1, 86_400]) expect(beginningOf(atTheStart(zoom), H, "opening").fogAt(390)).toBe(1);
});
