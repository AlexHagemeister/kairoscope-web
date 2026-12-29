// Nothing a person says may be dropped without a word. Phrases are put together here from pieces whose
// meaning is known, so what the reader makes of them can be checked without asking the reader.

import { expect, test } from "bun:test";
import { daysFromCivil, daysInMonth, fromUnixMs, type EntryTiming, type GivenDate } from "../time";
import { intlZones, namedZone } from "../time/intl-zones";
import { readWhen, type WhenContext } from "./index";

const zones = { viewer: namedZone("America/Los_Angeles")!, named: intlZones.named };
const context: WhenContext = { now: fromUnixMs(Date.parse("2026-12-27T20:00:05.400Z")), zones, locale: "en-US" };

/** First and last day, in days since 1970. */
type Days = readonly [number, number];
const months = (year: number, first: number, last = first): Days => [daysFromCivil(year, first, 1), daysFromCivil(year, last, daysInMonth(year, last))];
const day = (year: number, month: number, on: number): Days => [daysFromCivil(year, month, on), daysFromCivil(year, month, on)];

/** Words for a time in a year, and the days they name there. A part of a month counts as the month, where its words are kept. */
const EARLIER: Record<string, (year: number) => Days> = {
  june: (y) => months(y, 6), "early june": (y) => months(y, 6), "mid-june": (y) => months(y, 6), "the start of june": (y) => months(y, 6),
  "the first week of june": (y) => months(y, 6), "june 3": (y) => day(y, 6, 3), "june third": (y) => months(y, 6), spring: (y) => months(y, 3, 5), "late spring": (y) => months(y, 3, 5),
};
const LATER: Record<string, (year: number) => Days> = {
  july: (y) => months(y, 7), "early july": (y) => months(y, 7), "mid july": (y) => months(y, 7), "late-july": (y) => months(y, 7), "the end of july": (y) => months(y, 7),
  "the second week of july": (y) => months(y, 7), "july 9": (y) => day(y, 7, 9), fall: (y) => months(y, 9, 11), "early fall": (y) => months(y, 9, 11), christmas: (y) => day(y, 12, 25),
  "sometime in july": (y) => months(y, 7), "maybe july": (y) => months(y, 7),
};
const YEARS: Record<string, Days> = { "2003": months(2003, 1, 12), "early 2003": months(2003, 1, 4), "the end of 2003": months(2003, 9, 12) };
const LATER_YEARS: Record<string, Days> = { "2009": months(2009, 1, 12), "early 2009": months(2009, 1, 4), "the end of 2009": months(2009, 9, 12) };
const JOINS = [" to ", " until ", " till ", " through ", " thru ", " - ", "-", " – ", "–", "/", " / ", " and ", " & ", " + ", " or ", ", ", " ", " then ", ", then ", " and then ", " into ", " to maybe ", " up to ", " plus "];
const BEFORE = ["", "from ", "between ", "sometime ", "trip ", "our trip, ", "we lived there from "];

/** Words that a date without `said` still holds, as years, months, and days. */
const HELD = /^(?:january|june|july|christmas|spring|fall|\d+|from|between|to|until|till|through|thru|and|or|up|sometime|maybe|in|of|the|on)$/;

const daysOf = ({ from, to }: GivenDate): Days => {
  const last = to ?? from;
  const month = last.month ?? 12;
  return [daysFromCivil(from.year, from.month ?? 1, from.day ?? 1), daysFromCivil(last.year, month, last.day ?? daysInMonth(last.year, month))];
};
const dates = ({ start, end }: EntryTiming) => [start, end].filter((date): date is GivenDate => date !== null && typeof date === "object");

/** What went missing from a phrase that names these days, or null. */
function lost(phrase: string, [first, last]: Days, years: number[]): string | null {
  const read = readWhen(phrase, context);
  if (!read.ok) {
    const { from, to = from } = read.near ?? {};
    return from && years.some((year) => from.year <= year && to!.year >= year) ? null : `the steps do not open at ${years.join(" or ")}`;
  }
  return lostFrom(phrase, read.timing, [first, last]) ?? (read.apart ? lostFrom(phrase, read.apart.timing, [first, last], read.apart.name) : null);
}
/** `name` is what was told apart from when, and holds the rest of the words. */
function lostFrom(phrase: string, timing: EntryTiming, [first, last]: Days, name = ""): string | null {
  const given = dates(timing);
  if ((timing.end === null ? 1 : 2) !== given.length) return `an end is ${typeof timing.end === "string" ? timing.end : "unknown"}`;
  const covered = given.map(daysOf);
  if (covered[0][0] > first || covered.at(-1)![1] < last) return "placed in part";
  const said = [name, ...given.map((date) => date.said ?? "")].join(" ").toLowerCase();
  // "Early 2009" is stored as its first months, so it needs no words. "Early June" is stored as June, and does.
  const isExact = covered[0][0] === first && covered.at(-1)![1] === last;
  const words = (isExact ? phrase.replace(/(?:early|the end of) (?=\d{4})/gi, "") : phrase).toLowerCase().split(/[\s,/&+–-]+/).filter((word) => word && !HELD.test(word) && !said.includes(word));
  return words.length > 0 ? `dropped "${words.join(" ")}"` : null;
}

/** One in `every` is read, and one in three of those starts with a capital. A prime meets every piece with every other in time. */
function nothingLost(phrases: Iterable<readonly [string, Days, number[]]>, every = 1) {
  const all = [...phrases].filter((_, i) => i % every === 0);
  const wrong = all.flatMap(([phrase, days, years], i) => {
    const what = lost(i % 3 === 0 ? phrase[0].toUpperCase() + phrase.slice(1) : phrase, days, years);
    return what ? [`${phrase}: ${what}`] : [];
  });
  expect(all.length).toBeGreaterThan(50);
  expect(wrong).toEqual([]);
}
const A_WHILE = 60_000;

test("two dates, however they are joined", () => nothingLost((function* () {
  for (const before of BEFORE) for (const join of JOINS) {
    for (const [a, first] of Object.entries(EARLIER)) for (const [b, last] of Object.entries(LATER)) {
      const days: Days = [first(2009)[0], last(2009)[1]];
      yield [`${before}${a}${join}${b} 2009`, days, [2009]];
      yield [`${before}${a} 2009${join}${b}`, days, [2009]];
      yield [`${before}${a} 2008${join}${b} 2009`, [first(2008)[0], days[1]], [2008, 2009]];
      if (before === "") yield [`2009 ${a}${join}${b}`, days, [2009]];
    }
    for (const [a, first] of Object.entries(YEARS)) for (const [b, last] of Object.entries(LATER_YEARS)) {
      yield [`${before}${a}${join}${b}`, [first[0], last[1]], [2003, 2009]];
    }
  }
})(), process.env.EVERY_PHRASE ? 1 : 13), A_WHILE);

const LASTING: Record<string, number> = {
  "three days": 3, "ten days": 10, "a week": 7, "two weeks": 14, "six weeks": 42, "a month": 30, "a few months": 93, "fourteen months": 426, "two years": 730, "a couple of years": 730,
  "a decade": 3650, "20 years": 7300, "a year and a half": 540,
};
const VAGUELY = ["years", "ages", "many years", "a long time", "decades", "the rest of my life"];

test("a date, and how long it went on", () => nothingLost((function* () {
  const from: [string, Days][] = [
    ["2009", months(2009, 1, 12)], ["june 2009", months(2009, 6)], ["june 3 2009", day(2009, 6, 3)], ["early june 2009", months(2009, 6)], ["2009 june", months(2009, 6)],
    ["early 2009", months(2009, 1, 4)], ["summer 2009", months(2009, 6, 8)], ["christmas 2009", day(2009, 12, 25)],
  ];
  const ways: ((date: string, long: string) => string)[] = [
    (d, l) => `${d} for ${l}`, (d, l) => `${d}, for about ${l}`, (d, l) => `${d} lasting ${l}`, (d, l) => `${d}, ${l}`, (d, l) => `${d} ${l}`, (d, l) => `${d} and ${l}`,
    (d, l) => `for ${l} in ${d}`, (d, l) => `${l} in ${d}`, (d, l) => `${l}, ${d}`, (d, l) => `${l} from ${d}`, (d, l) => `${l} starting ${d}`, (d, l) => `from ${d} for ${l}`, (d, l) => `since ${d} for ${l}`,
    (d, l) => `in Spain for ${l}, ${d}`, (d, l) => `${d} in Spain for ${l}`, (d, l) => `trip ${d} for ${l}`, (d, l) => `in ${d} for ${l}`, (d, l) => `around ${d} for ${l}`,
  ];
  for (const [date, days] of from) for (const way of ways) {
    // Something as long as the date or shorter is somewhere in it. Anything longer goes on past it.
    for (const [long, count] of Object.entries(LASTING)) {
      // Past New Year the year still has where it began, and the words have the rest.
      const last = date.startsWith("christmas") ? days[1] : Math.max(days[1], days[0] + count - 1);
      yield [way(date, long), [days[0], last], [2009]];
    }
    for (const long of VAGUELY) if (way("", long).includes("for")) yield [way(date, long), [days[0], days[0] + 730], [2009]];
  }
})()));

test("a date, and that it went on", () => nothingLost((function* () {
  for (const date of ["2009", "june 2009", "june 3 2009", "early june 2009", "the summer of 2009", "early 2009"]) {
    for (const on of ["onwards", "onward", "and onwards", "on", "and on", "and after", "forward", "and later", "and the years after", "and beyond", "and up"]) yield [`${date} ${on}`, [daysFromCivil(2009, 1, 1), daysFromCivil(2010, 12, 31)], [2009]];
    for (const start of ["starting", "starting in", "beginning in", "starting from", "as of"]) yield [`${start} ${date}`, [daysFromCivil(2009, 1, 1), daysFromCivil(2010, 12, 31)], [2009]];
  }
})()));

test("a date, and doubt that says more", () => nothingLost((function* () {
  const doubts = ["not sure when", "not sure", "don't remember", "I don't remember", "don't know", "no idea when", "can't remember", "I don't know when it ended", "not sure when it started"];
  for (const doubt of doubts) for (const join of [", ", " ", " - ", ", but "]) {
    for (const [more, days] of [["maybe 2008", months(2008, 1, 12)], ["maybe june 2008", months(2008, 6)], ["maybe early 2008", months(2008, 1, 4)], ["or 2008", months(2008, 1, 12)]] as const)
      for (const by of [", ", " "]) yield [`2009${join}${doubt}${by}${more}`, [days[0], months(2009, 1, 12)[1]], [2008, 2009]];
    for (const more of ["june or july", "if it was june or july", "but before summer", "maybe the summer", "in june", "exactly in june", "in the evening", "early", "the third week", "it was a monday", "if it was the next year", "but the first week", "or the year before that", "the end of the year"]) for (const by of [", ", " "]) yield [`2009${join}${doubt}${by}${more}`, months(2009, 1, 12), [2009]];
    for (const more of ["for two years", "it lasted two years", "it went on a year and a half"]) yield [`2009${join}${doubt}, ${more}`, [months(2009, 1)[0], months(2010, 6)[1]], [2009]];
  }
})()));

/** Counted from now there may be no year to open the steps at, so these are read whole or not at all. */
function wholeOrAsked(phrases: Iterable<readonly [string, Days, string]>) {
  const all = [...phrases];
  let count = 0;
  const wrong = all.flatMap(([phrase, days, counted]) => {
    const read = readWhen(phrase, context);
    if (!read.ok) return [];
    count++;
    // The words that count from now become a date, and all the others have to be somewhere.
    const rest = phrase.replace(counted, "").replace(/\bat (?=the|early|mid|late)/, "");
    const what = lostFrom(rest, read.timing, days) ?? (read.apart ? lostFrom(rest, read.apart.timing, days, read.apart.name) : null)
      ?? (/\b(?:early|late|end|start|week|of|at|in june|june|summer)$/i.test(read.apart?.name ?? "") ? `the title is "${read.apart!.name}"` : null);
    return what ? [`${phrase}: ${what}`] : [];
  });
  expect(wrong).toEqual([]);
  expect(count).toBeGreaterThan(all.length / 10);
}
const NAMES = ["", "moved ", "got a job ", "we met ", "moved in "];

test("a time in last year, however it is put", () => wholeOrAsked((function* () {
  const parts: Record<string, (year: number) => Days> = {
    ...EARLIER, ...LATER, early: (y) => months(y, 1, 4), late: (y) => months(y, 9, 12), "the end of": (y) => months(y, 9, 12), "the start of": (y) => months(y, 1, 4), "the first half of": (y) => months(y, 1, 6),
  };
  for (const name of NAMES) for (const [part, days] of Object.entries(parts)) for (const way of [`${part} last year`, `in ${part} last year`, `at ${part} last year`, `${part}, last year`, `${part} of last year`, `last year in ${part}`, `last year, ${part}`]) {
    // "Last year in the end of" is on its way to something.
    if (/^last/.test(way) && !(part in EARLIER || part in LATER)) continue;
    yield [name + way, days(2025), "last year"];
  }
})()));

test("what stands beside a time that counts from now", () => wholeOrAsked((function* () {
  const counted: Record<string, Days> = {
    yesterday: day(2026, 12, 26), "last night": day(2026, 12, 26), "last week": [day(2026, 12, 14)[0], day(2026, 12, 20)[0]], "last weekend": [day(2026, 12, 19)[0], day(2026, 12, 20)[0]], "last month": months(2026, 11), "last year": months(2025, 1, 12),
    "last summer": months(2026, 6, 8), "two years ago": months(2024, 1, 12), "3 months ago": months(2026, 9), "this year": [day(2026, 1, 1)[0], day(2026, 12, 27)[0]], today: day(2026, 12, 27),
  };
  const before = ["early", "late", "the end of", "at the end of", "the first week of", "in the middle of", "in june", "a week before", "two weeks after we met", "over", "sometime after", "not", "exactly", "more than", "every day", "on monday"];
  const after = ["at seven", "around noon", "in june", "in the summer", "for two years", "or the day before", "maybe earlier", "before work", "with Sam", "in Rome"];
  for (const name of NAMES) for (const [when, days] of Object.entries(counted)) {
    // The parts of a year and of a month are inside it.
    for (const word of before) yield [`${name}${word} ${when}`, /^(?:early|late|the end|at the end|in the middle|in june)/.test(word) && /year|month/.test(when) ? [days[1], days[0]] : days, when];
    for (const word of after) yield [`${name}${when} ${word}`, days, when];
  }
})()));
