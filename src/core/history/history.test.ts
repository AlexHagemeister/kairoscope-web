import { describe, expect, test } from "bun:test";
import {
  BIG_BANG_UNCERTAINTY_YEARS, BIG_BANG_YEARS_AGO, checkNewEntry, compare, diffSeconds, extent, formatGiven, fromUnixMs, middle,
  parseTiming, UTC, type GivenDate, type Zones,
} from "../time";
import { history } from "./index";
import type { HistoryItem } from "./types";

const NOW = fromUnixMs(Date.UTC(2026, 11, 27));
const zones: Zones = { viewer: UTC, named: () => undefined };
const YEAR = 365.2425 * 86_400;

/** Years from the middle of a date to now. */
const age = (d: GivenDate) => diffSeconds(NOW, middle(extent(d, zones, NOW))) / YEAR;
const latest = (d: GivenDate) => (d.to ?? d.from).year;
const dates = (item: HistoryItem) =>
  item.end === null || item.end === "ongoing" ? [item.start] : [item.start, item.end];

describe("every item", () => {
  test("has its own id, in a form that can stay stable", () => {
    expect(new Set(history.map((i) => i.id)).size).toBe(history.length);
    for (const { id } of history) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  test.each(history.map((i) => [i.id, i] as const))("%s is complete", (_, item) => {
    const timing = parseTiming({ start: item.start, end: item.end });
    expect(timing).toEqual({ ok: true, value: { start: item.start, end: item.end } });
    // The start is before the end, and neither is in the future.
    expect(checkNewEntry(item, zones, NOW)).toBeNull();

    // Short enough to sit beside others on a phone.
    expect(item.name.length).toBeGreaterThan(0);
    expect(item.name.length).toBeLessThanOrEqual(28);

    // One quiet sentence.
    expect(item.text).toMatch(/^[^.!?]+\.$/);
    expect(item.text.length).toBeLessThanOrEqual(140);
    expect(item.name + item.text + item.source.title).not.toMatch(/[—!]/);

    expect(item.source.title.length).toBeGreaterThan(0);
    expect(new URL(item.source.url).protocol).toBe("https:");
    expect([1, 2, 3, 4, 5]).toContain(item.importance);
  });

  test("lies in the past", () => {
    for (const item of history) for (const d of dates(item)) expect(age(d)).toBeGreaterThan(0);
  });
});

test("the list runs from oldest to newest", () => {
  const starts = history.map((i) => extent(i.start, zones, NOW).from);
  expect(starts).toEqual(starts.toSorted(compare));
  expect(history[0]!.id).toBe("big-bang");
});

test("the moments VISION.md names are there", () => {
  const ids = history.map((i) => i.id);
  for (const id of ["big-bang", "earth-forms", "impact", "holocene", "fall-of-rome"]) expect(ids).toContain(id);
});

test("the Big Bang is where the time module puts it", () => {
  const { from, to } = history[0]!.start;
  expect(from.year).toBe(-BIG_BANG_YEARS_AGO - BIG_BANG_UNCERTAINTY_YEARS);
  expect(to?.year).toBe(-BIG_BANG_YEARS_AGO + BIG_BANG_UNCERTAINTY_YEARS);
});

describe("no date claims to know more than its source", () => {
  test("nothing before 10,000 BC is given as a single year", () => {
    for (const item of history) {
      for (const d of dates(item)) {
        if (latest(d) >= -9_999) continue;
        expect(d.to).toBeDefined();
        expect(d.said).toBeDefined();
      }
    }
  });

  test("a date is never left at 'about', which is only a year wide", () => {
    for (const item of history) for (const d of dates(item)) expect(d.about).toBe(false);
  });

  test("a wide range is said in plain words", () => {
    for (const item of history) {
      for (const d of dates(item)) if (d.from.year < -10_000) expect(formatGiven(d, "en-US")).toMatch(/years ago$/);
    }
  });

  test("nothing before the Gregorian calendar is given to the day", () => {
    for (const item of history) {
      for (const d of dates(item)) if (d.from.year < 1583) expect(d.from.month).toBeUndefined();
    }
  });
});

// A phone is 390 px wide. Names closer than about 44 px cannot both be tapped.
const WIDTH = 390;
const GAP = 44;

/** What a simple layout would show for the `span` years before today, by rank. */
function shown(span: number): string[] {
  const placed: { id: string; x: number }[] = [];
  const inView = history
    .map((i) => ({ id: i.id, importance: i.importance, x: WIDTH * (1 - age(i.start) / span) }))
    .filter(({ x }) => x >= 0);
  // Stable sort: the list is already oldest first, which is the tie rule.
  for (const item of inView.toSorted((a, b) => a.importance - b.importance)) {
    if (placed.every((p) => Math.abs(p.x - item.x) >= GAP)) placed.push(item);
  }
  return placed.map((p) => p.id);
}

describe("every zoom has a handful worth seeing", () => {
  const spans = [
    30, 60, 100, 200, 500, 1_000, 2_000, 5_000, 12_000, 30_000, 100_000, 500_000, 3e6, 1e7, 3e7, 1e8, 3e8, 6e8, 1.5e9,
    4.6e9, 1.4e10,
  ];

  test.each(spans)("the last %d years", (span) => {
    expect(shown(span).length).toBeGreaterThanOrEqual(3);
  });

  test.each(spans)("the last %d years hold no wall", (span) => {
    // The newest fifth always gathers everything more recent, so it is left out.
    for (let fifth = 0; fifth < 4; fifth++) {
      const oldest = span - (span * fifth) / 5;
      const inside = history.filter((i) => age(i.start) <= oldest && age(i.start) > oldest - span / 5);
      expect(inside.length).toBeLessThanOrEqual(15);
    }
  });

  test("the first rank stays rare", () => {
    expect(history.filter((i) => i.importance === 1).length).toBeLessThanOrEqual(history.length / 6);
  });

  test("the whole set stays curated", () => {
    expect(history.length).toBeGreaterThanOrEqual(90);
    expect(history.length).toBeLessThanOrEqual(130);
  });
});
