import { describe, expect, test } from "bun:test";
import { isGivenDate, type GivenDate } from "./given-date";
import { history } from "./index";
import type { HistoryItem } from "./types";

const TODAY = 2026 + 11 / 12;

/** The middle of a date as a year with a fraction. Close enough for counting. */
function middle(d: GivenDate): number {
  const years = (p: GivenDate["from"]) => p.year + ((p.month ?? 1) - 1) / 12 + ((p.day ?? 1) - 1) / 365;
  return (years(d.from) + years(d.to ?? d.from)) / 2;
}
const earliest = (d: GivenDate) => d.from.year;
const latest = (d: GivenDate) => (d.to ?? d.from).year;
const dates = (item: HistoryItem) =>
  item.end === null || item.end === "ongoing" ? [item.start] : [item.start, item.end];

describe("every item", () => {
  test("has its own id, in a form that can stay stable", () => {
    expect(new Set(history.map((i) => i.id)).size).toBe(history.length);
    for (const { id } of history) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  test.each(history.map((i) => [i.id, i] as const))("%s is complete", (_, item) => {
    for (const d of dates(item)) expect(isGivenDate(d)).toBe(true);
    if (item.end !== null && item.end !== "ongoing") {
      expect(middle(item.end)).toBeGreaterThan(middle(item.start));
    }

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
    for (const item of history) for (const d of dates(item)) expect(middle(d)).toBeLessThan(TODAY);
  });
});

test("the list runs from oldest to newest", () => {
  const starts = history.map((i) => earliest(i.start));
  expect(starts).toEqual(starts.toSorted((a, b) => a - b));
  expect(history[0]!.id).toBe("big-bang");
});

test("the moments VISION.md names are there", () => {
  const ids = history.map((i) => i.id);
  for (const id of ["big-bang", "earth-forms", "impact", "holocene", "fall-of-rome"]) expect(ids).toContain(id);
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
    .map((i) => ({ id: i.id, importance: i.importance, x: WIDTH * (1 - (TODAY - middle(i.start)) / span) }))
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
      const from = TODAY - span + (span * fifth) / 5;
      const inside = history.filter((i) => middle(i.start) >= from && middle(i.start) < from + span / 5);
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
