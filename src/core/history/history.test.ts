import { describe, expect, test } from "bun:test";
import {
  BIG_BANG_UNCERTAINTY_YEARS, BIG_BANG_YEARS_AGO, checkNewEntry, compare, diffSeconds, extent, fromUnixMs, middle,
  parseTiming, UTC, type GivenDate, type Zones,
} from "../time";
import { ago, bc, between, circa, mya, year } from "./dates";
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

  test("a range is said in plain words", () => {
    for (const item of history) for (const d of dates(item)) if (d.to) expect(d.said).toBeDefined();
  });

  test("nothing before the Gregorian calendar is given to the day", () => {
    for (const item of history) {
      for (const d of dates(item)) if (d.from.year < 1583) expect(d.from.month).toBeUndefined();
    }
  });
});

describe("the date helpers", () => {
  test("BC years count from 1 BC as 0", () => {
    expect([bc(1), bc(221), bc(3000)]).toEqual([0, -220, -2999]);
  });

  test("years ago count back from 2000, and from a million up are left round", () => {
    expect(ago(11_700, 5_000, "x")).toMatchObject({ from: { year: -9_700 }, to: { year: -3_000 } });
    expect(mya(66.1, 66, "x")).toMatchObject({ from: { year: -66_100_000 }, to: { year: -66_000_000 } });
  });

  test("ranges reach both ends and say so", () => {
    expect(circa(bc(2000), 100)).toMatchObject({ from: { year: -2_099 }, to: { year: -1_899 }, said: "around 2000 BC" });
    expect(between(bc(6), bc(4))).toMatchObject({ from: { year: -5 }, to: { year: -3 }, said: "between 6 and 4 BC" });
    expect(between(30, 33).said).toBe("between AD 30 and 33");
    expect(circa(500, 100).said).toBe("around AD 500");
    expect(between(1250, 1350).said).toBe("between 1250 and 1350");
    expect(year(476)).toMatchObject({ from: { year: 476 }, said: "AD 476" });
    expect(year(1492).said).toBeUndefined();
  });
});

/** The years a date's own words name, oldest and youngest. */
function yearsSaid(said: string): [number, number] {
  const bcWords = said.endsWith("BC");
  const century = [...said.matchAll(/(\d+)(?:st|nd|rd|th)/g)].map((m) => Number(m[1]));
  if (century.length > 0) {
    return bcWords
      ? [bc(100 * century[0]!), bc(100 * century.at(-1)! - 99)]
      : [100 * century[0]! - 99, 100 * century.at(-1)!];
  }
  const numbers = [...said.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replaceAll(",", "")));
  if (said.endsWith("years ago")) {
    const unit = said.includes("billion") ? 1e9 : said.includes("million") ? 1e6 : 1;
    const back = numbers.map((n) => n * unit).map((n) => (n >= 1e6 ? -n : 2000 - n));
    return [back[0]!, back.at(-1)!];
  }
  const named = bcWords ? numbers.map(bc) : numbers;
  return [named[0]!, named.at(-1)!];
}

describe("what the screen says agrees with where the line puts it", () => {
  const said = history.flatMap((i) => dates(i).filter((d) => d.said && !d.from.month).map((d) => [i.id, d] as const));

  test.each(said)("%s", (_, d) => {
    const [oldest, youngest] = yearsSaid(d.said!);
    const from = d.from.year;
    const to = (d.to ?? d.from).year;
    if (/century/.test(d.said!)) {
      expect(from).toBeGreaterThanOrEqual(oldest);
      expect(to).toBeLessThanOrEqual(youngest);
      return;
    }
    // Words round: "more than 230 million" for a range that ends at 233.
    const rounding = d.said!.endsWith("years ago") ? 0.02 * Math.abs(youngest) : 0;
    for (const y of [oldest, youngest]) {
      expect(y).toBeGreaterThanOrEqual(from - rounding);
      expect(y).toBeLessThanOrEqual(to + rounding);
    }
    // An item is placed by the middle of its range, so "about" and "around" must name that middle.
    if (/^(about|around)/.test(d.said!)) {
      const slack = d.said!.endsWith("years ago") ? 0.06 * Math.abs(oldest) : 1;
      expect(Math.abs((from + to) / 2 - oldest)).toBeLessThanOrEqual(slack);
    }
  });
});

test("a few dates everyone can check are where they belong", () => {
  const start = (id: string) => history.find((i) => i.id === id)!.start.from;
  expect(start("china-unified")).toEqual({ year: -220 });
  expect(start("roman-empire")).toEqual({ year: -26 });
  expect(start("fall-of-rome")).toEqual({ year: 476 });
  expect(start("columbus")).toEqual({ year: 1492 });
  expect(start("hiroshima")).toEqual({ year: 1945, month: 8, day: 6 });
  expect(start("moon-landing")).toEqual({ year: 1969, month: 7, day: 20 });
  expect(start("berlin-wall")).toEqual({ year: 1989, month: 11, day: 9 });
});

// A phone is 390 px wide. Names closer than about 44 px cannot both be tapped.
const WIDTH = 390;
const GAP = 44;

/** What a simple layout would show for the last `years` years, by rank. A span that began earlier sits at the edge. */
function shown(years: number): string[] {
  const placed: { id: string; x: number }[] = [];
  const inView = history
    .filter((i) => age(i.start) <= years || (i.end !== null && (i.end === "ongoing" || age(i.end) < years)))
    .map((i) => ({ id: i.id, importance: i.importance, x: Math.max(0, WIDTH * (1 - age(i.start) / years)) }));
  // Stable sort: the list is already oldest first, which is the tie rule.
  for (const item of inView.toSorted((a, b) => a.importance - b.importance)) {
    if (placed.every((p) => Math.abs(p.x - item.x) >= GAP)) placed.push(item);
  }
  return placed.map((p) => p.id);
}

describe("every zoom has a handful worth seeing", () => {
  // From 30 years to 14 billion, each step a little wider than the last, so no gap hides between two.
  const spans: number[] = [];
  for (let s = 30; s <= 1.4e10; s *= 1.05) spans.push(Math.round(s));

  test("at least three at every zoom", () => {
    expect(spans.filter((s) => shown(s).length < 3)).toEqual([]);
  });

  test("no fifth of the screen is a wall", () => {
    // The newest fifth always gathers everything more recent, so it is left out.
    const crowded = spans.filter((span) =>
      [0, 1, 2, 3].some((fifth) => {
        const oldest = span * (1 - fifth / 5);
        return history.filter((i) => age(i.start) <= oldest && age(i.start) > oldest - span / 5).length > 16;
      }),
    );
    expect(crowded).toEqual([]);
  });

  test("the first rank stays rare", () => {
    expect(history.filter((i) => i.importance === 1).length).toBeLessThanOrEqual(history.length / 6);
  });

  test("the whole set stays curated", () => {
    expect(history.length).toBeGreaterThanOrEqual(90);
    expect(history.length).toBeLessThanOrEqual(130);
  });
});
