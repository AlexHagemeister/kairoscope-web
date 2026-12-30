import { describe, expect, test } from "bun:test";
import { daysFromCivil } from "./civil";
import { givenAt, MAX_SAID_LENGTH, parseGivenDate, precisionOf, type GivenDate, type PartialDate } from "./given-date";
import { namedZone } from "./intl-zones";
import { formatGiven } from "./labels";
import { fromUnixMs, moment } from "./moment";
import { fixedZone, UTC } from "./zone";

const given = (from: PartialDate, rest: Partial<GivenDate> = {}): GivenDate => ({ v: 1, from, about: false, ...rest });
const problem = (input: unknown) => {
  const parsed = parseGivenDate(input);
  return parsed.ok ? null : parsed.problem;
};

describe("the validator", () => {
  test("accepts every precision and gives back exactly what was given", () => {
    const full = { year: 2009, month: 6, day: 5, hour: 15, minute: 4, second: 9, ms: 7 };
    const keys = Object.keys(full) as (keyof typeof full)[];
    for (let n = 1; n <= keys.length; n++) {
      const from = Object.fromEntries(keys.slice(0, n).map((k) => [k, full[k]])) as unknown as PartialDate;
      const date = given(from);
      expect(parseGivenDate(JSON.parse(JSON.stringify(date)))).toEqual({ ok: true, value: date });
      expect(precisionOf(from)).toBe(keys[n - 1]);
    }
  });

  test("never fills in what was not given", () => {
    const parsed = parseGivenDate({ v: 1, from: { year: 2009, month: undefined }, to: undefined, about: true });
    expect(parsed.ok && JSON.stringify(parsed.value)).toBe('{"v":1,"from":{"year":2009},"about":true}');
  });

  test("refuses the wrong shape", () => {
    for (const input of [
      null, undefined, 5, "2009", [], {}, { v: 1, about: false }, { v: 2, from: { year: 2009 }, about: false },
      { v: 1, from: { year: 2009 } }, { v: 1, from: { year: "2009" }, about: false },
      { v: 1, from: {}, about: false }, { v: 1, from: { year: null }, about: false },
      { v: 1, from: { year: 2009 }, about: "yes" }, { v: 1, from: { year: 2009 }, to: null, about: false },
      { v: 1, from: { year: 2009 }, about: false, said: 5 },
    ]) expect(problem(input)).toBe("shape");
  });

  test("refuses fields it does not know, at both levels", () => {
    expect(problem({ ...given({ year: 2009 }), extra: 1 })).toBe("unknown-field");
    expect(problem(given({ year: 2009, week: 3 } as PartialDate))).toBe("unknown-field");
    expect(problem(JSON.parse('{"v":1,"from":{"year":2009},"about":false,"__proto__":{}}'))).toBe("unknown-field");
  });

  test("refuses a gap in the fields", () => {
    expect(problem(given({ year: 2009, day: 5 }))).toBe("gap");
    expect(problem(given({ year: 2009, month: 1, day: 5, minute: 5 }))).toBe("gap");
    expect(problem(given({ year: 2009, hour: 5 }))).toBe("gap");
  });

  test("refuses dates that never were", () => {
    for (const from of [
      { year: 2009, month: 13 }, { year: 2009, month: 0 }, { year: 2009, month: 2, day: 29 },
      { year: 1900, month: 2, day: 29 }, { year: 2009, month: 4, day: 31 }, { year: 2009, month: 4, day: 0 },
      { year: 2009, month: 1, day: 1, hour: 24 }, { year: 2009, month: 1, day: 1, hour: 1, minute: 60 },
      { year: 2009.5 }, { year: NaN }, { year: Infinity }, { year: -14_000_000_001 },
    ]) expect(problem(given(from))).toBe("not-a-date");
    expect(problem(given({ year: 2008, month: 2, day: 29 }))).toBeNull();
    expect(problem(given({ year: 0, month: 2, day: 29 }))).toBeNull();
    expect(problem(given({ year: -13_807_000_000 }))).toBeNull();
  });

  test("a zone needs a clock time and a sane form", () => {
    const at = { year: 2009, month: 6, day: 5, hour: 15 };
    expect(problem(given({ ...at, tz: "America/Argentina/Buenos_Aires", offsetMin: -180 }))).toBeNull();
    expect(problem(given({ ...at, tz: "Etc/GMT+8" }))).toBeNull();
    // A phone may know a zone this device does not, so an unknown name is not refused.
    expect(problem(given({ ...at, tz: "Mars/Olympus_Mons" }))).toBeNull();
    for (const zone of [{ tz: "" }, { tz: "a b" }, { tz: "x".repeat(65) }, { offsetMin: 0.5 }, { offsetMin: 5000 }]) {
      expect(problem(given({ ...at, ...zone }))).toBe("zone");
    }
    expect(problem(given({ year: 2009, tz: "UTC" }))).toBe("zone");
    expect(problem(given({ year: 2009, month: 6, day: 5, offsetMin: 0 }))).toBe("zone");
  });

  test("bounds the person's words", () => {
    expect(problem(given({ year: 2009 }, { said: "the summer we moved" }))).toBeNull();
    expect(problem(given({ year: 2009 }, { said: "x".repeat(MAX_SAID_LENGTH) }))).toBeNull();
    expect(problem(given({ year: 2009 }, { said: "x".repeat(MAX_SAID_LENGTH + 1) }))).toBe("said");
    expect(problem(given({ year: 2009 }, { said: "  " }))).toBe("said");
    for (const said of ["\u200b", "a\0b", "half \ud83d"]) expect(problem(given({ year: 2009 }, { said }))).toBe("said");
    expect(problem(given({ year: 2009 }, { said: "\u{1f319}" }))).toBeNull();
  });

  test("a range runs forward, and its ends may differ in precision", () => {
    const range = (from: PartialDate, to: PartialDate) => problem(given(from, { to }));
    expect(range({ year: 1990 }, { year: 1999 })).toBeNull();
    expect(range({ year: 2009 }, { year: 2009 })).toBeNull();
    expect(range({ year: 2009, month: 6 }, { year: 2009 })).toBeNull();
    expect(range({ year: 2009 }, { year: 2009, month: 6 })).toBeNull();
    expect(range({ year: -66_011_000 }, { year: -65_989_000 })).toBeNull();
    expect(range({ year: 2010 }, { year: 2009 })).toBe("backwards");
    expect(range({ year: 2009, month: 6 }, { year: 2009, month: 5 })).toBe("backwards");
    expect(range({ year: -500 }, { year: -501 })).toBe("backwards");
  });

  test("a range of clock times compares instants when it can", () => {
    const tokyo = { year: 2026, month: 1, day: 2, hour: 10, offsetMin: 540 };
    const la = { year: 2026, month: 1, day: 1, hour: 23, offsetMin: -480 };
    expect(problem(given(tokyo, { to: la }))).toBeNull();
    expect(problem(given(la, { to: tokyo }))).toBe("backwards");
    const tokyoNamed = { year: 2026, month: 1, day: 2, hour: 10, tz: "Asia/Tokyo" };
    const laNamed = { year: 2026, month: 1, day: 1, hour: 23, tz: "America/Los_Angeles" };
    expect(problem(given(tokyoNamed, { to: laNamed }))).toBeNull();
    expect(problem(given(tokyoNamed, { to: { ...laNamed, year: 2025 } }))).toBe("backwards");
    // 1 AM on January 2 in Kiribati is still January 1 almost everywhere.
    const kiribati = { year: 2026, month: 1, day: 2, hour: 1, offsetMin: 840 };
    expect(problem(given(kiribati, { to: { year: 2026, month: 1, day: 1 } }))).toBeNull();
    const same = { year: 2026, month: 1, day: 1, tz: "Asia/Tokyo" };
    expect(problem(given({ ...same, hour: 5 }, { to: { ...same, hour: 4 } }))).toBe("backwards");
  });
});

describe("writing an instant down", () => {
  const at = fromUnixMs(Date.parse("2026-12-27T20:04:05.678Z"));

  test("an entry added now keeps the offset and the zone", () => {
    const LA = namedZone("America/Los_Angeles")!;
    const now = givenAt(at, "ms", LA, "America/Los_Angeles");
    expect(now).toEqual(given({
      year: 2026, month: 12, day: 27, hour: 12, minute: 4, second: 5, ms: 678,
      tz: "America/Los_Angeles", offsetMin: -480,
    }));
    expect(parseGivenDate(now).ok).toBe(true);
  });

  test("keeps every millisecond, and never runs ahead", () => {
    const evening = Date.parse("2026-12-27T20:00:05.000Z");
    for (let ms = 0; ms < 1000; ms++) expect(givenAt(fromUnixMs(evening + ms), "ms", UTC).from.ms).toBe(ms);
    const last = givenAt(moment(0, 86399.99999999), "ms", UTC).from;
    expect(last).toMatchObject({ day: 1, hour: 23, minute: 59, second: 59, ms: 999 });
    expect(givenAt(moment(0, 5.9996), "ms", UTC).from).toMatchObject({ second: 5, ms: 999 });
  });

  test("a coarser one holds only what it says, and floats", () => {
    expect(givenAt(at, "month", UTC, "UTC")).toEqual(given({ year: 2026, month: 12 }));
    expect(givenAt(at, "year", UTC)).toEqual(given({ year: 2026 }));
  });

  test("an offset with odd seconds is left to the zone's name", () => {
    const from = givenAt(at, "hour", fixedZone(-28378), "America/Los_Angeles").from;
    expect(from.offsetMin).toBeUndefined();
    expect(from.tz).toBe("America/Los_Angeles");
  });

  test("works far outside Date's range", () => {
    const deep = moment(daysFromCivil(-285_000_000, 2, 28), 3661.5);
    expect(givenAt(deep, "ms", UTC).from).toMatchObject({
      year: -285_000_000, month: 2, day: 28, hour: 1, minute: 1, second: 1, ms: 500,
    });
  });
});

describe("the formatter", () => {
  // Intl separates the time from AM with a narrow space in some versions.
  const clean = (text: string) => text.replace(/\s/g, " ");
  const say = (date: GivenDate) => clean(formatGiven(date, "en-US"));
  /** How a date and a time are joined ("at", ",") depends on this machine's language data. */
  const intl = (options: Intl.DateTimeFormatOptions) =>
    clean(new Intl.DateTimeFormat("en-US", {
      year: "numeric", month: "long", day: "numeric", hour: "numeric", ...options, timeZone: "UTC",
    }).format(Date.UTC(2009, 5, 5, 15, 4, 9, 7)));

  test("writes exactly the precision given", () => {
    const at = { year: 2009, month: 6, day: 5, hour: 15, minute: 4, second: 9, ms: 7 };
    expect(say(given({ year: 2009 }))).toBe("2009");
    expect(say(given({ year: 2009, month: 6 }))).toBe("June 2009");
    expect(say(given({ year: 2009, month: 6, day: 5 }))).toBe("June 5, 2009");
    expect(say(given({ year: 2009, month: 6, day: 5, hour: 15 }))).toBe(intl({}));
    expect(say(given({ year: 2009, month: 6, day: 5, hour: 15, minute: 4 }))).toBe(intl({ minute: "2-digit" }));
    expect(say(given(at))).toBe(
      intl({ minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3 }),
    );
  });

  test("around, and ranges", () => {
    expect(say(given({ year: 2009 }, { about: true }))).toBe("around 2009");
    expect(say(given({ year: 1990 }, { to: { year: 1999 } }))).toBe("1990 to 1999");
    expect(say(given({ year: 2009, month: 6 }, { to: { year: 2009, month: 8 } }))).toBe("June 2009 to August 2009");
    expect(say(given({ year: 2009 }, { to: { year: 2009 } }))).toBe("2009");
  });

  test("the person's own words win", () => {
    expect(say(given({ year: 2009, month: 6 }, { about: true, said: "the summer we moved" }))).toBe("the summer we moved");
  });

  test("BC and deep time", () => {
    expect(say(given({ year: 0 }))).toBe("1 BC");
    expect(say(given({ year: 1 }))).toBe("AD 1");
    expect(say(given({ year: -43, month: 3, day: 15 }))).toBe("March 15, 44 BC");
    expect(say(given({ year: -9999 }))).toBe("10,000 BC");
    expect(say(given({ year: -66_000_000 }))).toBe("66 million years ago");
    expect(say(given({ year: 1 - 66_000_000 }))).toBe("66 million years ago");
    expect(say(given({ year: -13_800_000_000 }))).toBe("13.8 billion years ago");
    // Not round, so nothing is dropped.
    expect(say(given({ year: -66_000_042 }))).toBe("66,000,043 BC");
    expect(say(given({ year: -1_000_010_000 }))).toBe("1,000,010,001 BC");
  });
});
