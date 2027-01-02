import { describe, expect, test } from "bun:test";
import { parseWhen } from "../entry";
import { civilFromDays, compare, daysFromCivil, formatGiven, fromUnixMs, parseGivenDate, unclippedExtent, type GivenDate } from "../time";
import { intlZones, namedZone } from "../time/intl-zones";
import { isAhead, type WhenContext } from "./build";
import {
  dateAt, discAt, engraved, GRAINS, isBlank, isLit, limitsOf, loosen, markAt, placeAt, restAt, RINGS, spanOf, standing, standOf, take, tapped, timeAt, toldOf,
  type Disc, type Grain, type Stand,
} from "./disc";
import { given, goOn, justNow, leaveOpen, place, readWhen, reshape, say, saidNothing, toggleAround, told, turnedTo, turnTo, wordsFor } from "./index";
import { canBeAround } from "./steps";

const zones = { viewer: namedZone("America/Los_Angeles")!, named: intlZones.named };
const at = (iso: string): WhenContext => ({ now: fromUnixMs(Date.parse(iso)), zones, tz: "America/Los_Angeles", locale: "en-US" });
/** Tuesday, December 29, 2026, 10:10 PM. */
const context = at("2026-12-30T06:10:00Z");
const disc = discAt(context);
const NOWS: [string, WhenContext][] = [
  ["an evening", context], ["2 in the morning", at("2026-12-30T10:00:00Z")], ["1 AM on January 1", at("2027-01-01T09:00:00Z")],
  ["a leap day", at("2028-02-29T20:00:00Z")], ["the clocks go back", at("2026-11-01T09:30:00Z")], ["a new decade", at("2030-01-01T14:00:00Z")],
];
const y = (year: number, more: Partial<GivenDate["from"]> = {}): GivenDate => ({ v: 1, from: { year, ...more }, about: false });
const read = (words: string, from = context) => say(given({ start: justNow(from), end: null }, false), words, from);
const words = (one: Disc, stand: Stand | null) => {
  const date = stand && dateAt(one, stand);
  return date && (date.said ?? Object.values(date.from).filter((value) => typeof value === "number").join("-"));
};
const markOf = (grain: Grain, date: GivenDate) => markAt(disc, grain, standOf(disc, date).at);

/** A date as what it covers and the words it keeps. */
const spelled = ({ from, to, said }: GivenDate) => {
  const one = (part: GivenDate["from"]) => [part.year, part.month, part.day, part.hour, part.minute].filter((value) => value !== undefined).join("-");
  return one(from) + (to ? `..${one(to)}` : "") + (said ? ` ${said}` : "");
};
/** One tap from just now, on the mark that this time is on. */
const tapAt = (one: Disc, grain: Grain, [year, month = 1, day = 1, hour = 12]: number[]) => {
  const time = { day: daysFromCivil(year, month, day), sec: (hour - 5) * 3600 };
  const got = tapped(one, { at: one.now, said: null }, grain, markAt(one, grain, time), {});
  return got && spelled(dateAt(one, got)!);
};

describe("one tap", () => {
  test.each<[Grain, number[], string | null]>([
    ["far", [1994], "1990..1999 the 1990s"],
    ["far", [2004], "2000..2009 the 2000s"],
    ["far", [1804], "1800..1809 between 1800 and 1809"],
    ["far", [1873], "1870..1879 the 1870s"],
    ["far", [2026], "2020..2029 the 2020s"],
    ["far", [1450], "1400..1499 the 1400s"],
    ["far", [50], "1..99 the first century"],
    ["year", [2009], "2009"],
    ["year", [1984], "1984"],
    ["year", [126], "126"],
    ["year", [2027], null],
    ["season", [2009, 1], "2008-12..2009-2 winter 2009"],
    ["season", [2009, 4], "2009-3..2009-5 spring 2009"],
    ["season", [2009, 7], "2009-6..2009-8 summer 2009"],
    ["season", [2009, 10], "2009-9..2009-11 autumn 2009"],
    ["season", [2008, 12], "2008-12..2009-2 winter 2009"],
    ["season", [2026, 12], "2026-12..2027-2 winter 2026–27"],
    ["month", [2009, 6], "2009-6"],
    ["month", [2026, 12], "2026-12"],
    ["month", [2027, 1], null],
    ["day", [1984, 3, 3], "1984-3-3"],
    ["day", [2024, 2, 29], "2024-2-29"],
    ["day", [2026, 12, 29], "2026-12-29"],
    ["day", [2026, 12, 28], "2026-12-28"],
    ["day", [2026, 12, 30], null],
    ["part", [2009, 6, 14, 8], "2009-6-14-5..2009-6-14-11 the morning of June 14, 2009"],
    ["part", [2009, 6, 14, 14], "2009-6-14-12..2009-6-14-16 the afternoon of June 14, 2009"],
    ["part", [2009, 6, 14, 18], "2009-6-14-17..2009-6-14-20 the evening of June 14, 2009"],
    ["part", [2009, 6, 14, 23], "2009-6-14-21..2009-6-15-4 the night of June 14, 2009"],
    ["part", [2026, 12, 29, 22], "2026-12-29-21..2026-12-29-22 the night of December 29, 2026"],
    ["hour", [2009, 6, 14, 5], "2009-6-14-5"],
    ["hour", [2009, 6, 14, 18], "2009-6-14-18"],
    ["hour", [2009, 6, 14, 26], "2009-6-15-2"],
    ["hour", [2026, 12, 29, 22], "2026-12-29-22"],
    ["hour", [2026, 12, 29, 23], null],
  ])("%s %p", (grain, time, expected) => expect(tapAt(disc, grain, time)).toBe(expected));

  // A night belongs to the evening it began on, the date changes at midnight, and what is under way ends now.
  test.each<[string, Grain, number[], string | null]>([
    ["2 in the morning", "day", [2026, 12, 29], "2026-12-29"],
    ["2 in the morning", "day", [2026, 12, 30], "2026-12-30"],
    ["2 in the morning", "part", [2026, 12, 29, 22], "2026-12-29-21..2026-12-30-2 the night of December 29, 2026"],
    ["2 in the morning", "hour", [2026, 12, 29, 26], "2026-12-30-2"],
    ["2 in the morning", "part", [2026, 12, 30, 8], null],
    ["1 AM on January 1", "far", [2024], "2020..2029 the 2020s"],
    ["1 AM on January 1", "year", [2027], "2027"],
    ["1 AM on January 1", "month", [2027, 1], "2027-1"],
    ["1 AM on January 1", "day", [2027, 1, 1], "2027-1-1"],
    ["1 AM on January 1", "day", [2026, 12, 31], "2026-12-31"],
    ["1 AM on January 1", "part", [2026, 12, 31, 22], "2026-12-31-21..2027-1-1-1 the night of December 31, 2026"],
    ["1 AM on January 1", "hour", [2026, 12, 31, 25], "2027-1-1-1"],
    ["a leap day", "day", [2028, 2, 29], "2028-2-29"],
    ["a leap day", "part", [2028, 2, 29, 8], "2028-2-29-5..2028-2-29-11 the morning of February 29, 2028"],
    ["a leap day", "part", [2028, 2, 29, 13], "2028-2-29-12..2028-2-29-12 the afternoon of February 29, 2028"],
    ["a leap day", "part", [2028, 2, 29, 18], null],
    ["the clocks go back", "day", [2026, 11, 1], "2026-11-1"],
    ["the clocks go back", "hour", [2026, 10, 31, 25], "2026-11-1-1"],
    ["the clocks go back", "part", [2026, 10, 31, 22], "2026-10-31-21..2026-11-1-1 the night of October 31, 2026"],
    ["a new decade", "far", [2030], "2030..2039 the 2030s"],
    ["a new decade", "far", [2025], "2020..2029 the 2020s"],
    ["a new decade", "year", [2030], "2030"],
    ["a new decade", "season", [2030, 1], "2029-12..2030-2 winter 2030"],
    ["a new decade", "part", [2030, 1, 1, 8], "2030-1-1-5..2030-1-1-6 the morning of January 1, 2030"],
  ])("%s: %s %p", (name, grain, time, expected) => expect(tapAt(discAt(NOWS.find(([one]) => one === name)![1]), grain, time)).toBe(expected));

  test("a night saved when it still ended at 3 is still that night", () => {
    const old = { ...y(2009, { month: 6, day: 14, hour: 21 }), to: { year: 2009, month: 6, day: 15, hour: 3 }, said: "the night of June 14, 2009" };
    expect(standOf(disc, old).said).toBe("part");
  });
});

describe("showing an answer", () => {
  test.each([
    ["March 3, 1984", "day"], ["summer 2009", "season"], ["June 2009", "month"], ["around 1950", "year"], ["the 1990s", "far"], ["1870s", "far"],
    ["early 1990s", "far"], ["late June 2009", "month"], ["1800s", null], ["yesterday evening", "part"], ["last night", "part"],
    ["this winter", "season"], ["yesterday at 3:15 pm", "minute"], ["yesterday at 3pm", "hour"], ["3000 BC", "year"], ["just now", "minute"],
  ] as const)("%s is lit as far as %s", (text, said) => {
    const giving = read(text);
    expect(giving.unplaced).toBe(false);
    const before = JSON.stringify(giving);
    expect(standing(disc, giving).said).toBe(said);
    expect(JSON.stringify(giving)).toBe(before);
  });
  test("words with no place light nothing, and stand where they point", () => {
    for (const [text, decade] of [["before 1995", "the 1990s"], ["summers in the 90s", "the 1990s"]] as const) {
      const stand = standing(disc, read(text));
      expect(stand.said).toBeNull();
      expect(words(disc, tapped(disc, stand, "far", markAt(disc, "far", stand.at), {}))).toBe(decade);
    }
    expect(standing(disc, read("when we were happy"))).toEqual({ at: disc.now, said: null });
  });
  test("what was typed is joined to the place a finger gives", () => {
    const giving = read("when we were happy");
    const next = place(giving, dateAt(disc, tapped(disc, standing(disc, giving), "year", 1998, {})!)!);
    expect(next.timing.start).toEqual({ ...y(1998), said: "when we were happy" });
  });
  test("just now stands at now, and an end nobody gave stands by the beginning", () => {
    expect(standing(disc, given({ start: justNow(context), end: null }, false))).toEqual({ at: disc.now, said: null });
    const stretch = reshape(given({ start: y(2009), end: null }, true), true, context);
    expect(standing(disc, stretch)).toEqual({ at: standOf(disc, y(2009)).at, said: null });
    expect(standing(disc, leaveOpen(stretch, "end", "ongoing"))).toEqual({ at: disc.now, said: null });
    expect(standing(disc, toggleAround(given({ start: y(1950), end: null }, true))).said).toBe("year");
  });
  test("a date from before the Big Bang stands at it", () => {
    const stand = standOf(disc, y(-13_949_999_999));
    expect(markAt(disc, "far", stand.at)).toBe(0);
  });
});

describe("turning", () => {
  const march = standOf(disc, y(2026, { month: 3, day: 31 }));
  test("what was said more finely goes along, and comes back whole", () => {
    expect(words(disc, restAt(disc, take(march, "year"), 2023, {}))).toBe("2023-3-31");
    expect(words(disc, restAt(disc, take(march, "month"), 2026 * 12 + 1, {}))).toBe("2026-2-28");
    expect(words(disc, restAt(disc, take(march, "month"), 2026 * 12 + 2, {}))).toBe("2026-3-31");
    expect(words(disc, restAt(disc, take(march, "far"), markOf("far", y(1985)), {}))).toBe("1986-3-31");
    const summer = standOf(disc, read("summer 2026").timing.start as GivenDate);
    expect(words(disc, restAt(disc, take(summer, "year"), 2009, {}))).toBe("summer 2009");
    const minute = standOf(disc, y(2009, { month: 6, day: 14, hour: 15, minute: 15 }));
    expect(words(disc, restAt(disc, take(minute, "year"), 2010, {}))).toBe("2010-6-14-15-15");
  });
  test("a day that has not come yet is not made up: only the year is said", () => {
    const eve = standOf(disc, y(2025, { month: 12, day: 31 }));
    expect(words(disc, restAt(disc, take(eve, "year"), 2026, {}))).toBe("2026");
    expect(restAt(disc, take(eve, "year"), 2027, {})).toBeNull();
  });
  test("in any order: the month first, then the year", () => {
    const month = restAt(disc, take({ at: disc.now, said: null }, "month"), 2026 * 12 + 2, {})!;
    expect(words(disc, restAt(disc, take(month, "year"), 1984, {}))).toBe("1984-3");
  });
  test("one ring says what was touched last", () => {
    const march = tapped(disc, { at: disc.now, said: null }, "month", 2009 * 12 + 2, {})!;
    expect(words(disc, tapped(disc, march, "season", markAt(disc, "season", march.at), {}))).toBe("spring 2009");
  });
  test("a tap says the mark that was touched, whatever was said before", () => {
    const born = standOf(disc, y(1984, { month: 3, day: 3, hour: 14 }));
    for (const grain of GRAINS.slice(0, -1)) for (const by of [-2, -1, 1, 2]) {
      const i = markAt(disc, grain, born.at) + by;
      expect([grain, by, markAt(disc, grain, tapped(disc, born, grain, i, {})!.at)]).toEqual([grain, by, i]);
    }
    expect(words(disc, tapped(disc, born, "season", 1984 * 4 + 2, {}))).toBe("summer 1984");
    // A turn by the name of a season turns the months, and the day goes along.
    expect(words(disc, restAt(disc, take(born, "season"), 1984 * 12 + 5, {}))).toBe("1984-6-3-14");
  });
  test("long ago", () => {
    const one = tapped(disc, { at: disc.now, said: null }, "far", disc.far.findIndex(({ count }) => count === 60e6), {})!;
    expect(words(disc, one)).toBe("60–70 million years ago");
    const two = tapped(disc, one, "year", 1 - disc.deep.length + disc.deep.findIndex(({ count }) => count === 66e6), {})!;
    expect(words(disc, two)).toBe("about 66 million years ago");
    expect(isBlank(two, "month")).toBe(true);
    expect(tapped(disc, two, "month", 5, {})).toBeNull();
    expect(words(disc, tapped(disc, one, "far", 0, {}))).toBe("13–13.8 billion years ago");
    // Said today, it is still that a few years on.
    expect(standOf(discAt(at("2030-06-01T12:00:00Z")), dateAt(disc, two)!).said).toBe("year");
  });
});

test("letting go goes looser one thing at a time, down to nothing", () => {
  const seen: (Grain | null)[] = [];
  for (let stand: Stand = standOf(disc, y(2009, { month: 6, day: 14, hour: 15, minute: 15 })); ; stand = loosen(disc, stand, {})!) {
    seen.push(stand.said);
    if (!stand.said) break;
  }
  expect(seen).toEqual(["minute", "hour", "part", "day", "month", "year", "far", null]);
  const june = standOf(disc, y(2009, { month: 6 }));
  const year = tapped(disc, june, "year", 2009, {})!;
  expect([year.said, tapped(disc, year, "year", 2009, {})!.said, isLit(june, "season")]).toEqual(["year", "far", false]);
});

test("something that cannot go back to just now keeps the last thing that is said", () => {
  const limits = limitsOf(read("the 1990s"), false);
  const last = standOf(disc, read("the 1990s").timing.start as GivenDate);
  expect([loosen(disc, last, limits), tapped(disc, last, "far", markAt(disc, "far", last.at), limits)]).toEqual([null, null]);
  expect(loosen(disc, last, limitsOf(read("the 1990s"), true))!.said).toBeNull();
  const year = standOf(disc, y(2009));
  expect(words(disc, loosen(disc, year, limits))).toBe("the 2000s");
  // An end of a stretch can always have no date.
  expect(limitsOf(reshape(read("2009"), true, context), false).isNeeded).toBeUndefined();
});
test("when nothing is said any more, an end has no date and a moment is just now", () => {
  const stretch = turnedTo(reshape(read("2003"), true, context), y(2010), context);
  expect(saidNothing(stretch, context).timing).toEqual({ start: y(2003), end: "unknown" });
  expect(saidNothing(read("2009"), context)).toMatchObject({ chosen: false, timing: { start: justNow(context), end: null } });
});

test("an end is never before its beginning, whichever is turned", () => {
  const stretch = reshape(given({ start: y(2009, { month: 6 }), end: null }, true), true, context);
  const limits = limitsOf(stretch, true);
  const nothing: Stand = { at: standOf(disc, y(2009, { month: 6 })).at, said: null };
  expect([2008, 2009, 2010].map((year) => words(disc, tapped(disc, nothing, "year", year, limits)))).toEqual([null, "2009", "2010"]);
  expect(limitsOf({ ...stretch, side: "start", timing: { start: y(2009), end: y(2012) } }, true)).toEqual({ before: y(2012) });
  expect([2011, 2012, 2013].map((year) => words(disc, tapped(disc, nothing, "year", year, { before: y(2012) })))).toEqual(["2011", "2012", null]);
});

test("a mark that ends where the stretch begins is before it, and one that begins where it ends is after it", () => {
  const nothing = (date: GivenDate): Stand => ({ at: standOf(disc, date).at, said: null });
  const [june, day] = [y(2009, { month: 6 }), y(2009, { month: 6, day: 14 })];
  for (const [grain, date, coarser] of [["year", y(2009), []], ["month", june, [["year", "2009"]]], ["day", day, [["month", "2009-6"], ["year", "2009"]]]] as const) {
    const i = markOf(grain, date);
    const taps = (limits: Parameters<typeof tapped>[4]) => [i - 1, i, i + 1].map((mark) => words(disc, tapped(disc, nothing(date), grain, mark, limits)));
    const [before, same, after] = taps({});
    expect(taps({ after: date })).toEqual([null, same, after]);
    expect(taps({ before: date })).toEqual([before, same, null]);
    for (const [ring, says] of coarser) {
      const mark = markOf(ring, date);
      expect([mark - 1, mark].map((one) => words(disc, tapped(disc, nothing(date), ring, one, { after: date })))).toEqual([null, says]);
      expect([mark, mark + 1].map((one) => words(disc, tapped(disc, nothing(date), ring, one, { before: date })))).toEqual([says, null]);
    }
  }
});

test("letting go of an end never puts it before its beginning", () => {
  const after = y(2009, { month: 6, day: 14 });
  const said: unknown[] = [];
  for (let stand = standOf(disc, y(2009, { month: 6, day: 14, hour: 2 })); stand.said; stand = loosen(disc, stand, { after })!) said.push(words(disc, stand));
  // The night began on the 13th.
  expect(said).toEqual(["2009-6-14-2", "the night of June 13, 2009", "2009-6", "2009", "the 2000s"]);
  const night = standOf(disc, y(2009, { month: 6, day: 14, hour: 2 }));
  expect(words(disc, tapped(disc, night, "day", markAt(disc, "day", night.at), { after }))).toBe("2009-6");
});

describe("a winter under way", () => {
  test.each([
    ["2026-12-20T20:00:00Z", "2026", "the 2020s"], ["2027-01-01T09:00:00Z", "2027", "the 2020s"], ["2027-01-10T20:00:00Z", "2027", "the 2020s"],
    ["2027-01-31T20:00:00Z", "2027", "the 2020s"], ["2030-01-10T20:00:00Z", "2030", "the 2030s"],
  ])("on %s is in %s", (iso, year, decade) => {
    const now = at(iso);
    const one = discAt(now);
    const typed = standing(one, read("this winter", now));
    const touched = tapped(one, { at: one.now, said: null }, "season", markAt(one, "season", one.now), {})!;
    for (const stand of [typed, touched]) {
      expect(stand.said).toBe("season");
      const loose = loosen(one, stand, {})!;
      expect([words(one, loose), words(one, loosen(one, loose, {}))]).toEqual([year, decade]);
    }
  });
  test("a winter that is over stands in the middle of it", () => {
    expect(standOf(disc, read("winter 2009").timing.start as GivenDate).at.day).toBe(daysFromCivil(2009, 1, 15));
  });
});

test("no month or day from before the year 1 is ever said", () => {
  const first = standOf(disc, y(1, { month: 1, day: 1 }));
  for (const grain of ["season", "month", "day", "part", "hour"] as const) for (const by of [-1, -3]) {
    const i = markAt(disc, grain, spanOf(disc, "day", first.at.day).from) + by;
    expect(tapped(disc, first, grain, i, {})).toBeNull();
    expect(restAt(disc, take(first, grain), i, {})).toBeNull();
  }
});

test("12–13 billion years ago is lit on the outer ring only, and that ring lets go of it", () => {
  const i = disc.far.findIndex(({ count }) => count === 12e9);
  const one = tapped(disc, { at: disc.now, said: null }, "far", i, {})!;
  const shown = standOf(disc, dateAt(disc, one)!);
  expect([shown.said, words(disc, shown)]).toEqual(["far", "12–13 billion years ago"]);
  expect(tapped(disc, shown, "far", i, {})!.said).toBeNull();
  for (const typed of ["about 12 billion years ago", "12 billion years ago"]) expect(standing(disc, read(typed)).said).toBe("year");
  expect(standing(disc, read("12 to 13 billion years ago")).said).toBe("far");
});

describe("what a finger says of what was said before", () => {
  test("around stays with a time that is as exact, also where a clock time loses its zone", () => {
    const giving = read("around 3pm yesterday");
    const stand = standing(disc, giving);
    const turn = (grain: Grain, by: number) => turnedTo(giving, dateAt(disc, restAt(disc, take(stand, grain), markAt(disc, grain, stand.at) + by, {})!)!, context).timing.start;
    expect(turn("day", -20)).toEqual({ v: 1, from: { year: 2026, month: 12, day: 8, hour: 15 }, about: true });
    expect(turnedTo(giving, y(2026), context).timing.start).toEqual(y(2026));
    expect(turnedTo(read("around 2009"), y(2010), context).timing.start).toEqual({ ...y(2010), about: true });
    expect(turnedTo(read("around 2009"), y(2009, { month: 6 }), context).timing.start).toEqual(y(2009, { month: 6 }));
  });
  test("a clock time of elsewhere stays on its clock on another day, and one of here stays here", () => {
    const clock = { month: 11, day: 6, hour: 13, minute: 49 };
    const here = context.zones.viewer.offsetAt(unclippedExtent(y(2026, clock), context.zones).from) / 60;
    for (const [zone, stays] of [[{ offsetMin: here + 60 }, true], [{ tz: "Asia/Tokyo" }, true], [{ offsetMin: here }, false], [{}, false]] as const) {
      const giving = given({ start: y(2026, { ...clock, ...zone }), end: null }, true), stand = standing(disc, giving);
      const turned = dateAt(disc, restAt(disc, take(stand, "year"), markAt(disc, "year", stand.at) - 3, {})!)!;
      expect(turnedTo(giving, turned, context).timing.start).toEqual(y(2023, { ...clock, ...(stays && zone) }));
      // Without a clock time there is no clock.
      expect(turnedTo(giving, y(2023), context).timing.start).toEqual(y(2023));
    }
  });
  test("words for an end are there to be kept when it has no date any more", () => {
    const end = reshape(read("2003"), true, context);
    const waiting = say(end, "when we moved out", context);
    const placed = turnedTo(waiting, y(2010), context);
    // Also after a look at the other end, and once it is on the line.
    const back = turnTo(turnTo(placed, "start"), "end");
    const kept = turnTo(given(placed.timing, true), "end");
    for (const state of [waiting, placed, back, kept]) expect(wordsFor(state, context)).toBe("when we moved out");
    for (const [sentence, title, left] of [
      ["party when I was eight", "", "when I was eight"], ["party when I was eight", "Mira", "party when I was eight"], ["born when it snowed", "", ""], ["born when it snowed", "Mira", "born when it snowed"], ["when we moved out", "", "when we moved out"],
    ]) {
      const placed = turnedTo(turnTo(reshape(read(sentence), true, context), "start"), y(1998), context);
      expect(wordsFor(told(placed, title).giving, context)).toBe(left);
      // Nothing of it is the title yet while it waits.
      expect(wordsFor(told(turnTo(reshape(read(sentence), true, context), "start"), title).giving, context)).toBe(sentence);
    }
    for (const state of [end, say(end, "2010", context), say(end, "summer 2009", context)]) expect(wordsFor(state, context)).toBe("");
  });
});

test("an hour of the night eight dates back is the same hour as when it is typed", () => {
  for (const back of [6, 7, 8, 9]) for (const hour of [3, 5, 22]) {
    const day = context.now.day - 1 - back;
    const { year, month, day: date } = civilFromDays(day);
    const stand = standOf(disc, y(year, { month, day: date, hour }));
    const said = dateAt(disc, stand)!;
    expect(readWhen(formatGiven(said, "en-US"), context)).toEqual({ ok: true, timing: { start: said, end: null } });
  }
});

test("whatever a finger does, the answer has been, can be kept, and shows as it was said", () => {
  let seed = 7;
  const random = (count: number) => (seed = (seed * 1664525 + 1013904223) >>> 0) % count;
  for (const [, from] of NOWS) {
    const one = discAt(from);
    const after = y(1999, { month: 8, day: 20 });
    for (const limits of [{}, { after }, { before: after }]) {
      let stand: Stand = { at: one.now, said: null };
      for (let k = 0; k < 1500; k++) {
        const grain = GRAINS[random(7)];
        const i = markAt(one, grain, stand.at) + random(9) - (grain === "far" ? 5 : 4);
        const next = random(4) === 0 ? loosen(one, stand, limits) : random(2) ? tapped(one, stand, grain, i, limits) : isBlank(stand, grain) ? null : restAt(one, take(stand, grain), i, limits);
        if (!next) continue;
        stand = next;
        const date = dateAt(one, stand);
        if (!date) continue;
        expect(isAhead(date, from)).toBe(false);
        expect(parseGivenDate(date)).toEqual({ ok: true, value: date });
        if (limits.after) expect(compare(unclippedExtent(date, zones).to, unclippedExtent(after, zones).softFrom)).toBeGreaterThan(0);
        if (random(8) === 0) {
          expect(parseWhen({ start: date, end: null }, { zones, now: from.now }).ok).toBe(true);
          const shown = standOf(one, date);
          expect([dateAt(one, shown), shown.said]).toEqual([date, stand.said]);
        }
      }
    }
  }
});

test("the rings are geared to one time, with no gap from now to the Big Bang", () => {
  for (const grain of RINGS.flat()) {
    const first = grain === "far" ? 0 : grain === "year" ? 1 - disc.deep.length : markAt(disc, grain, disc.now) - 900;
    const last = markAt(disc, grain, disc.now);
    for (let i = first; i < last; i++) expect(spanOf(disc, grain, i).to).toEqual(spanOf(disc, grain, i + 1).from);
    for (const place of [first + 0.5, last - 3.25, last - 0.5]) expect(placeAt(disc, grain, timeAt(disc, grain, place))).toBeCloseTo(place, 6);
  }
});

test("engraved as the phone writes it", () => {
  const show = (one: Disc, grain: Exclude<Grain, "minute">, date: GivenDate) => engraved(one, grain, markAt(one, grain, standOf(one, date).at));
  const day = y(1984, { month: 3, day: 3, hour: 15 });
  expect((["far", "year", "season", "month", "day", "part", "hour"] as const).map((grain) => Object.values(show(disc, grain, day)).join(" "))).toEqual(["1980s", "1984", "spring", "Mar", "3 Sat", "afternoon", "3"]);
  const german = discAt({ ...context, locale: "de-DE" });
  expect([show(german, "month", day).text, show(german, "day", day).small, show(german, "hour", day).text]).toEqual(["Mär", "Sa", "15"]);
  expect(engraved(disc, "far", disc.far.findIndex(({ count }) => count === 60e6))).toEqual({ text: "60", small: "million", quiet: true });
});

/** One mark of each kind in every so many, from the beginning to now. */
function marks(one: Disc): GivenDate[] {
  const all: GivenDate[] = [];
  const say = (grain: Grain, i: number) => {
    const date = dateAt(one, { at: spanOf(one, grain, i).from, said: grain });
    if (date && !isAhead(date, one.context)) all.push(date, ...(canBeAround(date) ? [{ ...date, about: true }] : []));
  };
  one.far.forEach((_, i) => say("far", i));
  for (let i = 1 - one.deep.length; i <= markAt(one, "year", one.now); i++) say("year", i);
  const first = daysFromCivil(1, 1, 1);
  for (const [grain, few, step] of [["season", 12, 7], ["month", 30, 13], ["day", 60, 1499], ["part", 40, 8009], ["hour", 60, 48_017], ["minute", 90, 2_900_017]] as const) {
    const last = markAt(one, grain, one.now) + (grain === "day" ? 1 : 0);
    for (let i = 0; i < few; i++) say(grain, last - i);
    for (let i = last - few; i > markAt(one, grain, { day: first, sec: 0 }); i -= step) say(grain, i);
  }
  return all;
}

describe("what it writes can be typed", () => {
  for (const [name, from] of NOWS) {
    test(`and is the same date: ${name}`, () => {
      const dates = marks(discAt(from));
      expect(dates.length).toBeGreaterThan(5000);
      const wrong = dates.filter((date) => !Bun.deepEquals(readWhen(formatGiven(date, "en-US"), from), { ok: true, timing: { start: date, end: null } }));
      expect(wrong.slice(0, 9).map((date) => formatGiven(date, "en-US"))).toEqual([]);
    });
  }
  test("a century is not taken for its first ten years", () => {
    expect(readWhen("the 1800s", context)).toMatchObject({ timing: { start: { from: { year: 1800 }, to: { year: 1899 } } } });
    expect(dateAt(disc, { at: { day: daysFromCivil(1803, 1, 1), sec: 0 }, said: "far" })).toMatchObject({ said: "between 1800 and 1809", to: { year: 1809 } });
  });
  test.each([
    ["66 million years ago", -65_999_999 + 2025 - 500_000, 1_000_000], ["about 66.04 million years ago", -66_042_973, 10_000], ["3 to 4 million years ago", null, 1_000_000],
    ["two million years ago", null, 100_000], ["12,500 years ago", null, 100], ["30,000 years ago", null, 1000], ["13.8 billion years ago", -13_786_999_999, 487_002_026],
  ])("%s", (typed, first, length) => {
    const read = readWhen(typed, context);
    if (!read.ok || read.timing.start === "unknown") throw new Error("not read");
    const { from, to, said } = read.timing.start;
    expect(said).toBe(typed);
    if (first !== null) expect(Math.abs(from.year - first)).toBeLessThan(2);
    expect(Math.abs(to!.year - from.year + 1 - length)).toBeLessThan(length / 10);
  });
  test.each(["66 million", "3–4 million", "30,000", "ad 0", "june ad 0", "like a million years ago", "a thousand years ago", "ad 30 minutes", "126", "around 126", "700s", "a million years", "4 to 3 million years ago", "20 billion years ago", "winter 2009–2015", "winter 1998-97"])("no date: %s", (typed) => {
    const read = readWhen(typed, context);
    expect(read.ok && read.timing.end === null).toBe(false);
  });
});

describe("the field over it", () => {
  const college = { name: "college", timing: { start: y(2008, { month: 9 }), end: y(2012, { month: 5 }) } };
  const there: WhenContext = { ...context, known: [college] };
  const said = (typed: string) => {
    const read = readWhen(typed, there);
    if (!read.ok || read.timing.start === "unknown") throw new Error(typed);
    return read.timing.start;
  };
  test.each([
    ["early 1990s", "1990 to 1993"], ["in college", "September 2008 to May 2012"], ["mid 2010", "May 2010 to August 2010"],
    // The words say it, or the disc is lit there.
    ["summer 2009", null], ["christmas 1998", null], ["the 90s", null], ["3/3/84", null], ["late June 2009", null], ["last night", null], ["tonight", null],
    ["around 2009", null], ["the 1740s", null], ["1800s", null], ["2009 or 2010", null], ["about 66 million years ago", null], ["66.04 million years ago", null], ["just now", null],
  ])("what the words were taken to cover is told where nothing shows it: %s", (typed, told) => expect(toldOf(said(typed), there)).toBe(told));

  test("going back to it writes on what stands there", () => {
    const from = given({ start: justNow(context), end: null }, false);
    const stretch = say(from, "2003 to 2007", context);
    expect(say(goOn(stretch, context), "2004", context).timing).toEqual({ start: y(2004), end: y(2007) });
    // Written and taken away again, the answer is what it was.
    const summer = say(from, "summer 2009", context);
    expect(say(say(goOn(summer, context), "ma", context), "", context).timing).toEqual(summer.timing);
    // What happened stays with another date.
    const born = say(from, "born March 3rd, 1984", context);
    expect(say(goOn(born, context), "March 4, 1984", context)).toMatchObject({ name: "born", timing: { start: y(1984, { month: 3, day: 4 }) } });
  });
  test("words that could not be read are gone on with, where they were put", () => {
    const happy = place(say(given({ start: justNow(context), end: null }, false), "when we were happy", context), y(1998));
    const kept = given(happy.timing, true);
    for (const state of [happy, kept]) {
      expect(goOn(state, context).words).toBe("when we were happy");
      expect(say(goOn(state, context), "when we were happiest", context)).toMatchObject({ unplaced: false, timing: { start: { from: { year: 1998 }, said: "when we were happiest" } } });
      expect(say(goOn(state, context), "2001", context).timing).toEqual({ start: y(2001), end: null });
      expect(say(goOn(state, context), "", context).timing).toEqual({ start: y(1998), end: null });
    }
  });
});

test("every ring can be drawn on the way to the beginning", () => {
  const { at } = standOf(disc, y(-66_000_000));
  for (const grain of ["season", "month", "day", "part", "hour"] as const) expect(engraved(disc, grain, markAt(disc, grain, at)).text).not.toBe("");
  expect(engraved(disc, "day", daysFromCivil(1984, 3, 3))).toEqual({ text: "3", small: "Sat" });
});
