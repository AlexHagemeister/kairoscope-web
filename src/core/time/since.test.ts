import { describe, expect, test } from "bun:test";
import { caption, labelWidth } from "./labels";
import { add, compare, diffSeconds, fromUnixMs, moment, type Moment } from "./moment";
import { BIG_BANG, sinceWeight } from "./since";
import { ticks } from "./ticks";
import { UTC } from "./zone";

const YEAR = 31_557_600;
const W = 390;
/** Whole years and a part of one, kept apart so that nothing rounds. */
const after = (years: number, seconds = 0): Moment => {
  const days = years * 365.25;
  return add(moment(BIG_BANG.day + Math.floor(days), (days % 1) * 86_400), seconds);
};
const rule = (center: Moment, secPerPx: number, width = W) => ticks({ center, secPerPx, width }, UTC, "en-US").ticks;
/** Those that anyone can see. */
const named = (center: Moment, secPerPx: number, width = W) =>
  ticks({ center, secPerPx, width }, UTC, "en-US").labels.filter(({ opacity }) => opacity > 0.03);
const labels = (center: Moment, secPerPx: number) => named(center, secPerPx).map(({ text }) => text);
const say = (center: Moment, secPerPx: number) => caption(center, secPerPx, UTC, "en-US");
/** The whole screen covers `span` seconds, with the Big Bang at its left edge. */
const opening = (span: number): [Moment, number] => [add(BIG_BANG, span / 2), span / W];

describe("the ruler near the Big Bang", () => {
  test("counts forward from it, at every zoom", () => {
    expect(labels(...opening(1e9 * YEAR))).toEqual(["200 million", "400 million", "600 million", "800 million", "1 billion"]);
    expect(labels(...opening(1e8 * YEAR))).toEqual(["20 million", "40 million", "60 million", "80 million", "100 million"]);
    expect(labels(...opening(1e6 * YEAR))).toEqual(["200,000 years", "400,000 years", "600,000 years", "800,000 years", "1 million"]);
    expect(labels(...opening(YEAR))).toContain("200 days");
    expect(labels(...opening(86_400))).toContain("12 hours");
    expect(labels(...opening(1))).toContain("0.4s");
  });

  test("further on, a tick within a year says its part of the count", () => {
    expect(labels(after(300_000, 90 * 86_400), 43_200)).toContain("day 100");
    expect(labels(after(300_000, 90 * 86_400 + 6 * 3600), 100)).toContain("hour 6");
    expect(labels(after(300_000), 43_200)).toContain("300,000 years");
  });

  test("there is always a label in the dark and the fog, and labels never touch", () => {
    for (const years of [0, 1, 1000, 380_000, 60_000_000, 400_000_000]) {
      for (let spp = 0.000025; spp < 9e6 * YEAR; spp *= 1.17) {
        for (const from of [0, 120, 300]) {
          const center = add(after(years), (from + W / 2) * spp);
          if (sinceWeight(center, spp) < 1) continue;
          const row = named(center, spp);
          expect(row.some(({ opacity }) => opacity > 0.3)).toBe(true);
          for (let i = 1; i < row.length; i++) {
            const half = (labelWidth(row[i].text) * row[i].size + labelWidth(row[i - 1].text) * row[i - 1].size) / 2;
            expect(row[i].x - row[i - 1].x).toBeGreaterThan(half);
          }
        }
      }
    }
  });

  test("nor is there a view without one at the widest zooms, with the Big Bang anywhere on the screen", () => {
    for (const width of [375, 390, 430]) {
      for (let spp = 3e6 * YEAR; spp < 9e6 * YEAR; spp *= 1.01) {
        for (let years = 0; years < 1e9; years += 2e7) {
          const shown = named(after(years), spp, width).filter(({ opacity }) => opacity > 0.3);
          expect(shown.length).toBeGreaterThan(0);
        }
      }
    }
  });

  test("nothing stands at the Big Bang or before it", () => {
    for (let spp = 0.000025; spp < 4e7 * YEAR; spp *= 3) {
      if (sinceWeight(BIG_BANG, spp) < 1) continue;
      for (const tick of rule(BIG_BANG, spp)) expect(compare(tick.at, BIG_BANG)).toBeGreaterThan(0);
    }
  });

  test("ticks stay exact at the closest zoom, 380,000 years on", () => {
    const row = named(after(380_000, 0.5), 0.001 / 40);
    expect(row.length).toBeGreaterThan(1);
    for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeCloseTo(row[1].x - row[0].x, 3);
  });
});

describe("where the two ways of counting meet", () => {
  test("the present never counts from the Big Bang, and the widest view counts back", () => {
    const now = fromUnixMs(Date.parse("2026-12-27T20:00:00Z"));
    for (let spp = 0.000025; spp < 4e7 * YEAR; spp *= 3) expect(sinceWeight(now, spp)).toBe(0);
    expect(sinceWeight(BIG_BANG, 8e7 * YEAR)).toBe(0);
  });

  test("the rulers take turns, fading, and the caption changes over once with them", () => {
    const strongest = (center: Moment) => Math.max(...rule(center, 2e6 * YEAR).map((t) => t.opacity));
    let changes = 0;
    let last: { way: string; most: number } | null = null;
    for (let years = 1.1e9; years < 1.4e9; years += 1e6) {
      const center = after(years);
      const texts = labels(center, 2e6 * YEAR);
      const ago = texts.filter((text) => text.endsWith("ago")).length;
      expect(ago === 0 || ago === texts.length).toBe(true);
      const way = say(center, 2e6 * YEAR).endsWith("ago") ? "ago" : "after";
      const most = strongest(center);
      if (last) expect(Math.abs(most - last.most)).toBeLessThan(0.05);
      if (last && way !== last.way) {
        changes += 1;
        expect(most).toBeLessThan(0.05);
      }
      last = { way, most };
    }
    expect(changes).toBe(1);
  });
});

test("the caption counts from the Big Bang, rounded to about a pixel, down to a second", () => {
  expect(say(BIG_BANG, 1)).toBe("The Big Bang");
  expect(say(BIG_BANG, 8e7 * YEAR)).toBe("The Big Bang");
  expect(say(add(BIG_BANG, 0.4), 0.001)).toBe("less than a second after the Big Bang");
  expect(say(add(BIG_BANG, 1.2), 0.01)).toBe("1 second after the Big Bang");
  expect(say(add(BIG_BANG, 200), 0.1)).toBe("3 minutes after the Big Bang");
  expect(say(after(0, 177 * 86_400), 86_400)).toBe("177 days after the Big Bang");
  expect(say(after(1), 3600)).toBe("1 year after the Big Bang");
  expect(say(after(380_000, 5), 1)).toBe("380,000 years after the Big Bang");
  expect(say(after(380_004), 1000 * YEAR)).toBe("380,000 years after the Big Bang");
  expect(say(after(1_234_567), 2000 * YEAR)).toBe("1.235 million years after the Big Bang");
  expect(diffSeconds(after(4), BIG_BANG)).toBe(4 * YEAR);
});
