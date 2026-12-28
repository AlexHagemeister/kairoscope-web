import { describe, expect, test } from "bun:test";
import {
  add, BIG_BANG, checkNewEntry, compare, diffSeconds, extent, formatTiming, fromUnixMs, isSinceDate, parseGivenDate,
  parseTiming, secondsSince, unclippedExtent, UTC, YEAR_SECONDS, type GivenDate, type HistoryDate, type SinceDate, type Zones,
} from "../time";
import { HISTORY_FROM_BIG_BANG_PX } from "../layout/tuning";
import { ago, bc, between, circa, mya, year } from "./dates";
import { history } from "./index";
import type { HistoryItem } from "./types";

const NOW = fromUnixMs(Date.UTC(2026, 11, 27));
const zones: Zones = { viewer: UTC, named: () => undefined };
const YEAR = 365.2425 * 86_400;

const middleOf = (d: HistoryDate) => {
  const { from, to } = extent(d, zones, NOW);
  return add(from, diffSeconds(to, from) / 2);
};
/** Years from the middle of a date to now. */
const age = (d: HistoryDate) => diffSeconds(NOW, middleOf(d)) / YEAR;
const latest = (d: GivenDate) => (d.to ?? d.from).year;
const allDates = (item: HistoryItem) =>
  item.end === null || item.end === "ongoing" ? [item.start] : [item.start, item.end];
/** Counted from now, or on the calendar. */
const dates = (item: HistoryItem) => allDates(item).filter((d): d is GivenDate => !isSinceDate(d));
/** Counted from the Big Bang. */
const early = history.flatMap((i) => allDates(i).filter(isSinceDate).map((d) => [i.id, d] as const));

describe("every item", () => {
  test("has its own id, in a form that can stay stable", () => {
    expect(new Set(history.map((i) => i.id)).size).toBe(history.length);
    for (const { id } of history) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  test.each(history.map((i) => [i.id, i] as const))("%s is complete", (_, item) => {
    const { start, end } = item;
    if (!isSinceDate(start) && !(typeof end === "object" && end && isSinceDate(end))) {
      expect(parseTiming({ start, end })).toEqual({ ok: true, value: { start, end } });
      // The start is before the end, and neither is in the future.
      expect(checkNewEntry({ start, end }, zones, NOW)).toBeNull();
    }

    // Short enough to sit beside others on a phone.
    expect(item.name.length).toBeGreaterThan(0);
    expect(item.name.length).toBeLessThanOrEqual(30);

    // One quiet sentence.
    expect(item.text).toMatch(/^[^.!?]+\.$/);
    expect(item.text.length).toBeLessThanOrEqual(140);
    expect(item.name + item.text + item.source.title).not.toMatch(/[—!]/);

    expect(item.source.title.length).toBeGreaterThan(0);
    expect(new URL(item.source.url).protocol).toBe("https:");
    expect([1, 2, 3, 4, 5]).toContain(item.importance);
  });

  test("lies in the past", () => {
    for (const item of history) for (const d of allDates(item)) expect(age(d)).toBeGreaterThan(0);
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

describe("dates counted from the Big Bang", () => {
  test("the first billion years are all dated that way, and the Big Bang is the start of it", () => {
    expect(history[0]!.start).toEqual({ after: [0, 0], said: "13.8 billion years ago" });
    expect(compare(unclippedExtent(history[0]!.start, zones).from, BIG_BANG)).toBe(0);
    expect(early.length).toBeGreaterThanOrEqual(15);
  });

  test.each(early.slice(1))("%s says what it holds, and has some looseness", (_, date) => {
    const [from, to] = date.after;
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    expect(to).toBeLessThan(1.5e9 * YEAR_SECONDS);
    const [low, high] = secondsSaid(date.said);
    if (low === high) {
      // The dot stands at the middle, so that is what the words must name.
      expect(Math.abs((from + to) / 2 / low - 1)).toBeLessThan(0.1);
    } else {
      expect([from / low, to / high].every((ratio) => Math.abs(ratio - 1) < 1e-9)).toBe(true);
    }
  });

  test("they fall where they say wherever the phone is, to better than a millionth of a second", () => {
    for (const [, { after: [from, to], said }] of early) {
      const date = { after: [from, to], said } as const;
      const there = unclippedExtent(date, { viewer: { offsetAt: () => 9 * 3600 }, named: () => undefined });
      expect(Math.abs(secondsSince(there.from) - from)).toBeLessThanOrEqual(1e-9 + from * 1e-12);
      expect(Math.abs(secondsSince(there.to) - to)).toBeLessThanOrEqual(1e-9 + to * 1e-12);
      expect(formatTiming({ start: date, end: null }, "en-US")).toBe(said);
    }
  });

  test("a person's entry cannot hold one", () => {
    expect(parseGivenDate(early[1]![1]).ok).toBe(false);
  });
});

/** What a date's words name, earliest and latest, in seconds after the Big Bang. */
function secondsSaid(said: string): [number, number] {
  const known: Record<string, [number, number]> = {
    "about a hundred-thousandth of a second after the Big Bang": [3e-6, 24e-6],
    "in the first thousandth of a second after the Big Bang": [1e-4, 1e-3],
    "about a twentieth of a second after the Big Bang": [0.05, 0.05],
    "about a second after the Big Bang": [1, 1],
    "about a year after the Big Bang": [YEAR_SECONDS, YEAR_SECONDS],
    "about a billion years after the Big Bang": [1e9 * YEAR_SECONDS, 1e9 * YEAR_SECONDS],
  };
  if (known[said]) return known[said];
  const [, a, b, scale, unit] =
    /^(?:about |between )?([\d,]+)(?: (?:to|and) ([\d,]+))? ?(million)? (second|minute|hour|day|year)s after(?: the Big Bang)?$/.exec(said)!;
  const size = { second: 1, minute: 60, hour: 3600, day: 86_400, year: YEAR_SECONDS }[unit!]! * (scale ? 1e6 : 1);
  const seconds = (n: string) => Number(n.replaceAll(",", "")) * size;
  return [seconds(a!), seconds(b ?? a!)];
}

describe("the six dates that are our own sums", () => {
  // The Planck 2018 universe: 67.66 km/s/Mpc, 31.11% matter, light at 2.7255 K and three kinds of neutrino.
  const H0 = 67.66 / 3.0857e19;
  const LIGHT = 2.4728e-5 / 0.6766 ** 2;
  const RADIATION = LIGHT * (1 + 0.2271 * 3.046);
  const rate = (a: number) => H0 * Math.sqrt(RADIATION / a ** 4 + 0.3111 / a ** 3 + 1 - 0.3111 - RADIATION);
  /** Seconds from the Big Bang until lengths were this share of today's. */
  const when = (size: number) => {
    const [low, steps] = [Math.log(size) - 25, 20_000];
    const step = 25 / steps;
    return Array.from({ length: steps }, (_, i) => step / rate(Math.exp(low + (i + 0.5) * step))).reduce((sum, t) => sum + t, 0);
  };
  const TODAY_LIGHT_YEARS = 93e9;
  const KELVIN_PER_MEV = 1.1605e10;
  const holds = (id: string, seconds: number) => {
    const [from, to] = (history.find((i) => i.id === id)!.start as SinceDate).after;
    expect(seconds).toBeGreaterThan(from);
    expect(seconds).toBeLessThan(to);
  };

  test("the sums give the age of the universe, and the known date of the first light", () => {
    expect(when(1) / YEAR_SECONDS / 1e9).toBeCloseTo(13.79, 1);
    expect(when(1 / 1090.8) / YEAR_SECONDS).toBeCloseTo(372_000, -4);
  });

  test("the widths", () => {
    holds("milky-way-wide", when(87_400 / TODAY_LIGHT_YEARS));
    holds("milky-way-wide", when(100_000 / TODAY_LIGHT_YEARS));
    // As far as Andromeda each way, so twice that across.
    holds("andromeda-away", when(5e6 / TODAY_LIGHT_YEARS));
    // Before electrons met their antiparticles and heated the light, it was cooler for its size, by
    // the cube root of 3.91 / 10.75. Then t = 2.4 / sqrt(10.75) / T^2, with T in MeV.
    const mev = ((2.7255 * TODAY_LIGHT_YEARS) / 4.25 / KELVIN_PER_MEV) * (3.91 / 10.75) ** (1 / 3);
    holds("next-star-wide", 2.4 / Math.sqrt(10.75) / mev ** 2);
  });

  test("the air, the Sun's heart, and the X-rays", () => {
    // What light and neutrinos weigh, in kg a cubic meter, is 3 / (32 pi G t^2).
    holds("thinner-than-air", Math.sqrt(3 / (32 * Math.PI * 6.674e-11 * 1.225)));
    holds("cooler-than-the-sun", when(2.7255 / 15e6));
    // The light is brightest at 2.898e6 / T nanometers, and X-rays end at 10.
    holds("glow-softens", when(2.7255 / (2.898e6 / 10)));
  });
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
  const start = (id: string) => (history.find((i) => i.id === id)!.start as GivenDate).from;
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

const apart = ({ start }: HistoryItem, years: number) =>
  !isSinceDate(start) ||
  secondsSince(middleOf(start)) / YEAR >= (years / WIDTH) * HISTORY_FROM_BIG_BANG_PX;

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
        // What is dated from the Big Bang and too close to stand apart from it is not shown (core/layout).
        return history.filter((i) => apart(i, span) && age(i.start) <= oldest && age(i.start) > oldest - span / 5).length > 16;
      }),
    );
    expect(crowded).toEqual([]);
  });

  test("the first rank stays rare", () => {
    expect(history.filter((i) => i.importance === 1).length).toBeLessThanOrEqual(history.length / 6);
  });

  test("the whole set stays curated", () => {
    expect(history.length).toBeGreaterThanOrEqual(90);
    expect(history.length).toBeLessThanOrEqual(150);
  });
});
