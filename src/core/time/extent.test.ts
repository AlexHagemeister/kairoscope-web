import { describe, expect, test } from "bun:test";
import { checkNewEntry, isSpan, parseTiming, SERVER_SLACK_SECONDS, type EntryTiming } from "./entry-timing";
import { AROUND_SECONDS, extent, middle, spanExtent } from "./extent";
import type { GivenDate, PartialDate } from "./given-date";
import { namedZone } from "./intl-zones";
import { compare, diffSeconds, fromUnixMs } from "./moment";
import { UTC, type Zones } from "./zone";

const at = (iso: string) => fromUnixMs(Date.parse(iso));
const zones = (id: string): Zones => ({ viewer: namedZone(id)!, named: namedZone });
const LA = zones("America/Los_Angeles");
const NOW = at("2026-12-27T20:00:00Z");
const given = (from: PartialDate, rest: Partial<GivenDate> = {}): GivenDate => ({ v: 1, from, about: false, ...rest });
const hours = (e: { from: typeof NOW; to: typeof NOW }) => diffSeconds(e.to, e.from) / 3600;

describe("extent", () => {
  test("covers all of a loose date, in the viewer's zone", () => {
    expect(extent(given({ year: 2009 }), LA, NOW)).toEqual({
      from: at("2009-01-01T08:00Z"), to: at("2010-01-01T08:00Z"),
      softFrom: at("2009-01-01T08:00Z"), softTo: at("2010-01-01T08:00Z"),
    });
    expect(extent(given({ year: 2009, month: 12 }), LA, NOW)).toMatchObject({
      from: at("2009-12-01T08:00Z"), to: at("2010-01-01T08:00Z"),
    });
    expect(extent(given({ year: 2009, month: 6, day: 5 }), LA, NOW).from).toEqual(at("2009-06-05T07:00Z"));
  });

  test("today, this month, and this year stop at now", () => {
    for (const from of [{ year: 2026, month: 12, day: 27 }, { year: 2026, month: 12 }, { year: 2026 }]) {
      const e = extent(given(from, { about: true }), LA, NOW);
      expect(e.to).toEqual(NOW);
      expect(e.softTo).toEqual(NOW);
      expect(compare(e.from, NOW)).toBeLessThan(0);
      expect(compare(middle(e), NOW)).toBeLessThan(0);
    }
  });

  test("a stored date wholly after now sits at the dot with no length", () => {
    const e = extent(given({ year: 2030 }, { about: true }), LA, NOW);
    expect(e).toEqual({ from: NOW, to: NOW, softFrom: NOW, softTo: NOW });
  });

  test("days are 23 and 25 hours long when the clocks change", () => {
    expect(hours(extent(given({ year: 2026, month: 3, day: 8 }), LA, NOW))).toBe(23);
    expect(hours(extent(given({ year: 2026, month: 11, day: 1 }), LA, NOW))).toBe(25);
  });

  test("a clock time lasts its own unit, even across a clock change", () => {
    const night = { year: 2026, month: 11, day: 1, hour: 1 };
    expect(hours(extent(given(night), LA, NOW))).toBe(1);
    expect(hours(extent(given({ ...night, minute: 59 }), LA, NOW)) * 60).toBeCloseTo(1, 9);
    const skipped = extent(given({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }), LA, NOW);
    expect(skipped.from).toEqual(at("2026-03-08T10:30Z"));
  });

  test("a date with no clock time is that date anywhere, and a clock time stays in its zone", () => {
    const date = given({ year: 2020, month: 6, day: 5 });
    const Tokyo = zones("Asia/Tokyo");
    expect(diffSeconds(extent(date, LA, NOW).from, extent(date, Tokyo, NOW).from) / 3600).toBe(16);

    const noon = { year: 2020, month: 6, day: 5, hour: 12 };
    const from = (d: PartialDate, z: Zones) => extent(given(d), z, NOW).from;
    expect(from({ ...noon, offsetMin: 540, tz: "America/New_York" }, LA)).toEqual(at("2020-06-05T03:00Z"));
    expect(from({ ...noon, tz: "Asia/Tokyo" }, LA)).toEqual(at("2020-06-05T03:00Z"));
    expect(from({ ...noon, tz: "Mars/Olympus_Mons" }, LA)).toEqual(from(noon, LA));
    expect(from(noon, Tokyo)).toEqual(at("2020-06-05T03:00Z"));
  });

  test("a range is inclusive of both ends", () => {
    const nineties = extent(given({ year: 1990 }, { to: { year: 1999 } }), LA, NOW);
    expect(nineties.from).toEqual(at("1990-01-01T08:00Z"));
    expect(nineties.to).toEqual(at("2000-01-01T08:00Z"));
    const impact = extent(given({ year: -66_011_000 }, { to: { year: -65_989_000 } }), LA, NOW);
    expect(hours(impact) / 24 / 365.2425).toBeCloseTo(22_001, 0);
  });

  test("around adds soft margins outside the date and leaves the date alone", () => {
    const plain = extent(given({ year: 2009 }), LA, NOW);
    const around = extent(given({ year: 2009 }, { about: true }), LA, NOW);
    expect(around.from).toEqual(plain.from);
    expect(around.to).toEqual(plain.to);
    expect(diffSeconds(around.from, around.softFrom)).toBe(AROUND_SECONDS.year);
    expect(diffSeconds(around.softTo, around.to)).toBe(AROUND_SECONDS.year);
  });

  test("each end of a range around some time has the margin of its own precision", () => {
    const e = extent(given({ year: 2009 }, { to: { year: 2010, month: 6 }, about: true }), LA, NOW);
    expect(diffSeconds(e.from, e.softFrom)).toBe(AROUND_SECONDS.year);
    expect(diffSeconds(e.softTo, e.to)).toBe(AROUND_SECONDS.month);
  });

  test("a range whose zones turn it inside out has no length, not a negative one", () => {
    const e = extent(
      given({ year: 2020, month: 1, day: 2, hour: 0, tz: "America/Los_Angeles" },
        { to: { year: 2020, month: 1, day: 1, hour: 23, tz: "Asia/Tokyo" } }), LA, NOW);
    expect(compare(e.from, e.to)).toBe(0);
  });
});

describe("spanExtent", () => {
  test("solid between two loose ends, from the earliest start to the latest end", () => {
    const s = spanExtent(given({ year: 2001 }), given({ year: 2005 }), LA, NOW);
    expect(s).toMatchObject({
      from: at("2001-01-01T08:00Z"), to: at("2006-01-01T08:00Z"),
      core: { from: at("2002-01-01T08:00Z"), to: at("2005-01-01T08:00Z") },
      startUnknown: false, endUnknown: false, ongoing: false,
    });
  });

  test("no solid part when the ends touch or blur into each other", () => {
    expect(spanExtent(given({ year: 2001 }), given({ year: 2002 }), LA, NOW).core).toBeNull();
    expect(spanExtent(given({ year: 2001 }), given({ year: 2001 }), LA, NOW).core).toBeNull();
  });

  test("around ends the wrong way round still run left to right", () => {
    const s = spanExtent(given({ year: 2011 }, { about: true }), given({ year: 2009 }, { about: true }), LA, NOW);
    expect(s.from).toEqual(at("2009-01-01T08:00Z"));
    expect(s.to).toEqual(at("2012-01-01T08:00Z"));
    expect(compare(s.softFrom, s.softTo)).toBeLessThan(0);
    expect(s.core).toBeNull();
  });

  test("ongoing runs to the dot", () => {
    const s = spanExtent(given({ year: 2020 }), "ongoing", LA, NOW);
    expect(s).toMatchObject({ to: NOW, ongoing: true, core: { from: at("2021-01-01T08:00Z"), to: NOW } });
    expect(spanExtent(given({ year: 2026 }), "ongoing", LA, NOW).core).toBeNull();
  });

  test("an unknown end leaves only the end that is known", () => {
    const end = spanExtent("unknown", given({ year: 2005 }), LA, NOW);
    expect(end).toMatchObject({ from: at("2005-01-01T08:00Z"), to: at("2006-01-01T08:00Z"), core: null, startUnknown: true });
    const start = spanExtent(given({ year: 2005 }), "unknown", LA, NOW);
    expect(start).toMatchObject({ from: at("2005-01-01T08:00Z"), to: at("2006-01-01T08:00Z"), core: null, endUnknown: true });
    expect(spanExtent("unknown", "ongoing", LA, NOW)).toMatchObject({ from: NOW, to: NOW, startUnknown: true, ongoing: true });
    expect(() => spanExtent("unknown", "unknown", LA, NOW)).toThrow();
  });

  test("never passes the dot", () => {
    const s = spanExtent(given({ year: 2025 }, { about: true }), given({ year: 2026 }, { about: true }), LA, NOW);
    expect(s.to).toEqual(NOW);
    expect(s.softTo).toEqual(NOW);
  });
});

describe("entry timing", () => {
  const y2009 = given({ year: 2009 });

  test("reads events and spans back as they were", () => {
    for (const timing of [
      { start: y2009, end: null }, { start: y2009, end: "ongoing" }, { start: y2009, end: "unknown" },
      { start: "unknown", end: y2009 }, { start: "unknown", end: "ongoing" }, { start: y2009, end: given({ year: 2012 }) },
      // Backwards and future entries still read: only saving a new one refuses them.
      { start: y2009, end: given({ year: 1999 }) }, { start: given({ year: 2999 }), end: null },
    ] as EntryTiming[]) {
      expect(parseTiming(JSON.parse(JSON.stringify(timing)))).toEqual({ ok: true, value: timing });
      expect(isSpan(timing)).toBe(timing.end !== null);
    }
  });

  test("refuses a timing that says nothing, and names the bad end", () => {
    const problem = (input: unknown) => {
      const parsed = parseTiming(input);
      return parsed.ok ? null : parsed.problem;
    };
    expect(problem({ start: "unknown", end: "unknown" })).toBe("no-known-end");
    expect(problem({ start: "unknown", end: null })).toBe("no-known-end");
    expect(problem({ start: y2009 })).toBe("shape");
    expect(problem({ end: null })).toBe("shape");
    expect(problem(null)).toBe("shape");
    expect(problem({ start: y2009, end: null, type: "event" })).toBe("unknown-field");
    expect(problem({ start: "ongoing", end: null })).toEqual({ end: "start", problem: "shape" });
    expect(problem({ start: y2009, end: given({ year: 2009, day: 1 }) })).toEqual({ end: "end", problem: "gap" });
  });

  const check = (start: EntryTiming["start"], end: EntryTiming["end"], z = LA, slack = 0) =>
    checkNewEntry({ start, end }, z, NOW, slack);

  test("order: refused only when no reading of the two dates works", () => {
    expect(check(y2009, y2009)).toBeNull();
    expect(check(given({ year: 2009, month: 6 }), y2009)).toBeNull();
    expect(check(given({ year: 2010 }), y2009)).toBe("ends-before-start");
    expect(check(given({ year: 2010 }, { about: true }), y2009)).toBeNull();
    expect(check(given({ year: 2013 }, { about: true }), given({ year: 2009 }, { about: true }))).toBe("ends-before-start");
    expect(check(given({ year: 2010 }), "unknown")).toBeNull();
    expect(check("unknown", y2009)).toBeNull();
  });

  test("a day the zone skipped is still in order with itself", () => {
    const skipped = given({ year: 2011, month: 12, day: 30 });
    expect(check(skipped, skipped, zones("Pacific/Apia"))).toBeNull();
  });

  test("future: today and this year are fine, tomorrow is not", () => {
    const day = (d: number) => given({ year: 2026, month: 12, day: d });
    expect(check(given({ year: 2026 }), null)).toBeNull();
    expect(check(day(27), null)).toBeNull();
    expect(check(day(28), null)).toBe("start-in-future");
    expect(check(day(28), "ongoing")).toBe("start-in-future");
    expect(check(y2009, day(28))).toBe("end-in-future");
    expect(check(y2009, given({ year: 2027 }))).toBe("end-in-future");
  });

  test("the server's slack lets in a place where it is already tomorrow", () => {
    const server: Zones = { viewer: UTC, named: namedZone };
    const tomorrow = given({ year: 2026, month: 12, day: 28 });
    expect(check(tomorrow, null, server)).toBe("start-in-future");
    expect(check(tomorrow, null, server, SERVER_SLACK_SECONDS)).toBeNull();
    expect(check(given({ year: 2026, month: 12, day: 29 }), null, server, SERVER_SLACK_SECONDS)).toBe("start-in-future");
  });

  test("the server's slack covers order only where the viewer's zone matters", () => {
    const server: Zones = { viewer: UTC, named: namedZone };
    // January 5 in Kiribati begins on January 4, UTC.
    const floating = given({ year: 2026, month: 1, day: 5 });
    const early = given({ year: 2026, month: 1, day: 5, hour: 1, offsetMin: 14 * 60 });
    expect(check(floating, early, zones("Pacific/Kiritimati"))).toBeNull();
    expect(check(floating, early, server, SERVER_SLACK_SECONDS)).toBeNull();
    // A zone the server does not know reads as the server's own, so it needs the slack too.
    const unknown = given({ year: 2026, month: 1, day: 5, hour: 1, tz: "Mars/Olympus_Mons" });
    const known = given({ year: 2026, month: 1, day: 4, hour: 20, offsetMin: 0 });
    expect(check(unknown, known, server, SERVER_SLACK_SECONDS)).toBeNull();
    const day4 = given({ year: 2026, month: 1, day: 4 });
    expect(check(floating, day4, server, SERVER_SLACK_SECONDS)).toBe("ends-before-start");
  });

  test("an entry added this instant passes", () => {
    const now = given({ year: 2026, month: 12, day: 27, hour: 12, minute: 0, second: 0, ms: 0, offsetMin: -480 });
    expect(check(now, null)).toBeNull();
    expect(extent(now, LA, NOW).to).toEqual(NOW);
  });
});
