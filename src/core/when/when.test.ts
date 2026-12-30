import { describe, expect, test } from "bun:test";
import { parseWhen } from "../entry";
import { add, BIG_BANG, caption, countsFromBigBang, diffSeconds, formatTiming, fromUnixMs, ticks, unclippedExtent, UTC, YEAR_SECONDS, type EntryTiming, type GivenDate, type Moment } from "../time";
import { intlZones, namedZone } from "../time/intl-zones";
import { covers as spelled, justNow, lookAt, lookedAt, offers, pointedAt, readWhen, trail, type WhenContext } from "./index";
import { decadeOf } from "./read";

// Sunday, December 27, 2026, 12:00:05 in Los Angeles.
const now = fromUnixMs(Date.parse("2026-12-27T20:00:05.400Z"));
const zones = { viewer: namedZone("America/Los_Angeles")!, named: intlZones.named };
const context: WhenContext = { now, zones, tz: "America/Los_Angeles", locale: "en-US" };
const y = (year: number) => ({ v: 1 as const, from: { year }, about: false });
const known = [
  { name: "Born in Lisbon", timing: { start: { v: 1 as const, from: { year: 1990, month: 9, day: 2 }, about: false }, end: null } },
  { name: "College", timing: { start: y(2008), end: y(2012) } },
];

const timingOf = (text: string, more: Partial<WhenContext> = {}): EntryTiming | string => {
  const read = readWhen(text, { ...context, ...more });
  return read.ok ? read.timing : read.reason;
};
const says = (text: string, more?: Partial<WhenContext>) => {
  const timing = timingOf(text, more);
  return typeof timing === "string" ? timing : formatTiming(timing, "en-US");
};
/** The years, months, and days covered, without the words. */
const covers = (text: string, more?: Partial<WhenContext>) => {
  const timing = timingOf(text, more);
  if (typeof timing === "string") return timing;
  const show = (date: EntryTiming["start"] | EntryTiming["end"]) => {
    if (date === null || typeof date === "string") return date;
    const part = ({ year, month, day, hour, minute }: typeof date.from) => [year, month, day, hour, minute].filter((x) => x !== undefined).join("-");
    return `${date.about ? "~" : ""}${part(date.from)}${date.to ? `..${part(date.to)}` : ""}`;
  };
  return timing.end === null ? show(timing.start) : `${show(timing.start)} > ${show(timing.end)}`;
};

/** A view with this in its middle. */
const viewOn = (center: Moment, secPerPx: number) => ({ center, secPerPx, width: 390 });
const pointed = (at: Moment, secPerPx: number, there: WhenContext) => pointedAt(at, viewOn(at, secPerPx), there);
const looked = (at: Moment, secPerPx: number, there: WhenContext) => lookedAt(at, viewOn(at, secPerPx), there);

describe("what cannot be placed", () => {
  test.each(["tomorrow", "Tomorrow morning", "the day after tomorrow", "next week", "next summer", "in 3 days", "in two weeks time", "later today", "sometime tomorrow", "next christmas", "2030", "June 14, 2027", "2030 to 2035"])(
    "still to come: %s", (text) => expect(covers(text)).toBe("ahead"));
  // One side of a year is not that year, and nobody said how far from it.
  test.each([
    ["before 1995", "1990..1999"], ["before 1990", "1980..1989"], ["sometime after 2003", "2000..2009"], ["after 1999", "2000..2009"],
    ["before June 98", "1990..1999"],
  ])("%s starts looking in its decade", (text, decade) => {
    const read = readWhen(text, context);
    if (read.ok || !read.years) throw new Error("placed, or no years");
    const near = decadeOf(read.years, context)!;
    expect(read.reason).toBe("unclear");
    expect(`${near.from.year}..${near.to!.year}`).toBe(decade);
  });
  test.each(["the year after 1995", "a while before the move of 1995", "not 1995", "the week after graduation 1995", "graduation 1995 or 1996",
    "wasn't 2009", "I don't know 2009", "past 1995", "towards 2009", "by the end of 2009", "almost 2000", "when I turned 40", "my dad turned 60", "at 45", "Highway 61", "super bowl 50",
    "flight 1549", "1500 people", "the next summer after college"])(
    "no year is taken from: %s", (text) => expect(covers(text)).toBe("unclear"));
  test.each([
    ["trip to Paris 2008", "2008"], ["moved to Oregon in 2011", "2011"], ["mom and dad's wedding 1985", "1985"], ["2015 move to Portland", "2015"],
    ["summer camp june 1998", "1998-6"], ["june trip to Paris 2009", "2009"], ["a year abroad 2009", "2009"], ["two weeks in Spain, june 2009", "2009-6"], ["my two year old's birthday, june 2009", "2009-6"],
    ["spring break, april 2009", "2009-4"], ["christmas trip, december 2009", "2009-12"], ["snowboarding for the first time 2009", "2009"], ["ten year reunion june 2009", "2009-6"], ["my two-year-old's birthday, june 2009", "2009-6"], ["one year wedding anniversary june 3 2009", "2009-6-3"],
    ["trip in mid to late june 2009", "2009-6"], ["Spain in early to mid 2009", "2009"], ["camping over the weekend june 2009", "2009-6"], ["it may well have been june 2009", "2009-6"], ["we may have moved june 2009", "2009-6"], ["from early to late june 2009", "2009-6"], ["beginning to middle of june 2009", "2009-6"], ["in May with Beth, june 2009", "2009-6"],
    ["there for the first time in years, june 2009", "2009-6"], ["wedding of April and Tom, june 2009", "2009-6"], ["fall semester started august 2009", "2009-8"], ["christmas shopping november 2009", "2009-11"], ["moved out for good june 2009", "2009-6"],
    ["end of college 2012", "2012"], ["2008 June", "2008-6"], ["wedding around 2009", "~2009"], ["road trip, maybe 2009", "~2009"], ["our trip, June 98", "1998-6"],
    ["maybe the wedding 2009", "~2009"], ["wedding at the end of 2009", "2009-9..2009-12"], ["moved start of 2015", "2015-1..2015-4"], ["trip at the end of June 2009", "2009-6"], ["might be 2009", "~2009"], ["it could have been 2009", "~2009"],
  ])("a year is taken from: %s", (text, expected) => expect(covers(text)).toBe(expected));
  test("tonight, at noon, is still to come", () => expect(covers("tonight")).toBe("ahead"));
  test("each end of a stretch keeps its own words", () => expect(says("summer '98 to 2002")).toBe("summer '98, until 2002"));
  test("their words stay with the year", () => expect(says("spring break 2008")).toBe("spring break 2008"));
  test("tonight, in the evening, goes on until now", () =>
    expect(covers("tonight", { now: fromUnixMs(Date.parse("2026-12-28T02:00:00Z")) })).toBe("2026-12-27-17..2026-12-27-18"));
  test("a part of a day that is under way goes on until now, typed or tapped, and its steps still lead to it", () => {
    for (const [at, words, days, hours] of [
      ["2026-12-27T16:30:00Z", "this morning", "today", "2026-12-27-5..2026-12-27-8"], ["2026-12-27T16:30:00Z", "today in the morning", "today", "2026-12-27-5..2026-12-27-8"],
      ["2026-12-28T02:30:00Z", "this evening", "today", "2026-12-27-17..2026-12-27-18"], ["2026-12-28T02:30:00Z", "this morning", "today", "2026-12-27-5..2026-12-27-11"],
      ["2026-12-28T09:30:00Z", "last night", "yesterday", "2026-12-27-21..2026-12-28-1"], ["2026-12-28T09:30:00Z", "sunday night", "yesterday", "2026-12-27-21..2026-12-28-1"],
    ] as const) {
      const there = { ...context, now: fromUnixMs(Date.parse(at)) };
      expect(covers(words, there)).toBe(hours);
      const { start } = timingOf(words, there) as { start: GivenDate };
      const day = offers(null, there)[0].steps.find(({ label }) => label === days)!.date;
      const part = trail(start, there).at(-1)!.label;
      expect(offers(day, there)[0].steps.find(({ label }) => label === part)!.date).toEqual(start);
      expect(offers(start, there)[0].kind).toBe("hours");
      const own = { ...start, said: "over breakfast" };
      expect(trail(own, there).at(-1)).toMatchObject({ label: part, date: own });
      // The next day it is still that part of the day.
      expect(trail(start, { ...there, now: add(there.now, 86_400) }).at(-1)).toMatchObject({ label: part, date: start });
    }
  });
  test("tonight after midnight began the day before", () =>
    expect(covers("tonight", { now: fromUnixMs(Date.parse("2026-12-27T09:00:00Z")) })).toBe("2026-12-26-17..2026-12-27-1"));

  test.each([
    ["feb 30 2020", "2020"], ["tuesday march 3 2025 at 9am", "2025"], ["june 3 2009 for two weeks", "2009"], ["our trips in '98 and so on", "1998"],
    ["2003 for two years", "2003"], ["2003 for a year", "2003"], ["june 2009 for a month", "2009"], ["two years in Spain, 2003", "2003"], ["from june 2009 for two weeks", "2009"],
    ["our trip, the first week of june to early july 2009", "2009"], ["between early june and early july 2009", "2009"], ["june, july 2009", "2009"], ["june into early july 2009", "2009"], ["late june to june 5 2009", "2009"], ["3-4 june 2009 9am", "2009"], ["2009 for two summers", "2009"], ["2009 for quite a while", "2009"], ["2009 for a few good years", "2009"], ["2009, not sure when, it went on a year", "2009"], ["two weeks in the old house, june 3 2009", "2009"], ["2009, not sure when, it lasted two years", "2009"], ["the week of june 3 2009", "2009"], ["saturday, sunday june 7 2009", "2009"], ["the wedding to the end of june 2009", "2009"],
    ["2009 onwards", "2009"], ["starting in 2009", "2009"], ["beginning in 2009", "2009"], ["2009, not sure when, maybe june", "2009"], ["2009, don't know if it was june or july", "2009"],
    ["the year after 1995", "1990..1999"], ["1995 or 1997", "1990..1999"], ["not 1995", "1990..1999"], ["summers in the 90s", "1990..1999"], ["our trips in the nineties", "1990..1999"],
    ["monday march 4 2025", "2025"], ["on monday march 4 2025", "2025"], ["it was monday march 4 2025", "2025"], ["mon. march 4 2025", "2025"], ["last monday march 4 2025", "2025"],
    ["wed march 4 2025 to friday march 8 2025", "2025"], ["80s party 2009 or so we think", "2009"], ["june 5-98", null],
    ["in my late twenties", null], ["her mid-30s", null], ["march for two weeks", null],
    ["1999 or 2005", null], ["flight 1549", null], ["summers in my twenties", null], ["a while back", null], ["yesterday 5:30", null],
  ])("not a date, and starts looking where it names one: %s", (text, near) => {
    const read = readWhen(text, context);
    if (read.ok) throw new Error("placed");
    const { from, to } = read.near ?? {};
    expect([read.reason, from ? `${from.year}${to ? `..${to.year}` : ""}` : null]).toEqual(["unclear", near]);
  });
});

describe("what happened and when, in one breath", () => {
  /** What it is called, and what is left to say when. */
  const apart = (text: string, more?: Partial<WhenContext>) => {
    const read = readWhen(text, { ...context, ...more });
    if (!read.ok) return read.reason;
    return read.apart ? `${read.apart.name} | ${formatTiming(read.apart.timing, "en-US")}` : `| ${formatTiming(read.timing, "en-US")}`;
  };
  test.each([
    ["born March 3rd, 1984", "born | March 3, 1984"], ["Born March 3rd, 1984.", "Born | March 3, 1984"], ["born, 3/3/84", "born | March 3, 1984"],
    ["I was born on March 3rd, 1984", "I was born | March 3, 1984"], ["March 3 1984 born", "born | March 3, 1984"], ["born '84", "born | 1984"],
    ["moved to Oakland in March 2015", "moved to Oakland | March 2015"], ["March 2015 moved to Oakland", "moved to Oakland | March 2015"], ["March 2015: moved to Oakland.", "moved to Oakland | March 2015"],
    ["in June 2010 we got married", "we got married | June 2010"], ["we got married on June 5, 2010 in Rome", "we got married in Rome | June 5, 2010"], ["went to Rome in May 2010 with Dana", "went to Rome with Dana | May 2010"],
    ["got the dog around 2009", "got the dog | around 2009"], ["around 2009 got the dog", "got the dog | around 2009"], ["road trip, maybe 2009", "road trip | around 2009"], ["maybe the wedding 2009", "the wedding | around 2009"],
    ["spring break 2008", "spring break | 2008"], ["2008 spring break", "spring break | 2008"], ["trip to Peru, summer 2012", "trip to Peru | summer 2012"], ["christmas 2009 at grandma’s", "at grandma’s | christmas 2009"],
    ["broke my arm in the 90s", "broke my arm | the 90s"], ["surfing the early 90s", "surfing | the early 90s"],
    ["trip in mid to late june 2009", "trip | mid to late june 2009"], ["wedding at the end of 2009", "wedding | the end of 2009"], ["graduation, the first week of June 2009", "graduation | the first week of June 2009"],
    ["my 30th birthday in June 2014", "my 30th birthday | June 2014"], ["turned 40 in 2019", "turned 40 | 2019"], ["hike with June in June 2015", "hike with June | June 2015"], ["fall semester started august 2009", "fall semester started | August 2009"],
    ["got “the call” in 2009", "got “the call” | 2009"], ["Washington D.C. 2009", "Washington D.C. | 2009"],
  ])("%s", (text, expected) => expect(apart(text)).toBe(expected));
  test.each([
    ["moved house yesterday", "moved house | December 26, 2026"], ["yesterday moved house", "moved house | December 26, 2026"], ["moved in yesterday", "moved in | December 26, 2026"],
    ["lunch with Sam yesterday evening", "lunch with Sam | the evening of December 26, 2026"], ["dinner last night", "dinner | the night of December 26, 2026"],
    ["saw a heron last Friday", "saw a heron | December 25, 2026"], ["new job last month", "new job | November 2026"], ["quit smoking 3 years ago", "quit smoking | 2023"],
    ["call at 9am today", "call | December 27, 2026 at 9 AM"], ["dinner last night at 7", "dinner | December 26, 2026 at 7 PM"], ["checked in yesterday at noon", "checked in | December 26, 2026 at 12 PM"],
    ["moved at the end of last year", "moved | the end of 2025"], ["late last year moved house", "moved house | late 2025"], ["got a job in march last year", "got a job | March 2025"], ["trip on July 4 last year", "trip | July 4, 2025"], ["quit late last month", "quit | late November 2026"],
    ["moved in at the beginning of this month", "moved in | the beginning of December 2026"], ["moved around christmas last year", "moved | around christmas 2025"],
  ])("counted from now: %s", (text, expected) => expect(apart(text)).toBe(expected));
  test.each([
    ["college 2008 to 2012", "college | 2008 to 2012"], ["college from 2008 to 2012", "college | 2008 to 2012"], ["2008 to 2012 college", "college | 2008 to 2012"], ["high school: 2003-07", "high school | 2003 to 2007"],
    ["lived in Lisbon since 2019", "lived in Lisbon | since 2019"], ["worked at the bakery 2010 to now", "worked at the bakery | since 2010"], ["lived with Jo until 2015", "lived with Jo | until 2015"],
    ["our trip, early june to early july 2009", "our trip | early june 2009, until early july 2009"],
  ])("a stretch: %s", (text, expected) => expect(apart(text)).toBe(expected));
  test.each(["early 90s", "yesterday evening", "March 3rd, 1984", "around 2009", "2003 to 2007", "the first week of June 2009", "summer 2012", "christmas 2009", "it may well have been June 2009", "my summer 2009", "maybe the summer of 2009", "not sure, 2009"])(
    "only says when: %s", (text) => expect(apart(text)).not.toMatch(/^[^|]+\|/));
  test("so do words that count from what is on the line", () => {
    expect(apart("in college", { known })).toBe("| college");
    expect(apart("summer when I was eight", { known })).toBe("| summer when I was eight");
    expect(apart("broke my arm when I was eight", { known })).toBe("broke my arm | when I was eight");
    // Being born is on the line as soon as it was said so.
    const born = readWhen("born September 2nd, 1990", context);
    if (!born.ok || !born.apart) throw new Error("not born");
    expect(apart("broke my arm when I was eight", { known: [born.apart] })).toBe("broke my arm | when I was eight");
  });
  // A wrong date is worse than none.
  test.each([
    "apollo 11 july 1969", "iPhone 4 june 2010", "Friday market", "May came to visit", "christmas shopping", "as soon as I may", "Highway 61", "read 1984 in 2009", "read 2009 in bed", "born in March", "born March 3rd", "woke up at 5:30",
    "took the 2:30 train yesterday", "ran a marathon in 3 hours", "summers in the 90s", "party before 1995", "wasn't there 2009", "in Spain for two years, 2003", "school from 1990 to 1995, loved it", "we met, not sure when, 2009 or 2011", 
    "moved in 2015 to Portland",
  ])("not split: %s", (text) => expect(apart(text)).toBe("unclear"));
  test("still to come", () => {
    for (const text of ["dentist tomorrow", "trip to Rome next month", "party in 2030", "party 2030", "2030 party", "wedding on June 5 2030", "class of 2027", "2027 June"]) expect([text, apart(text)]).toEqual([text, "ahead"]);
  });
  test("these are the month, and not a person", () => expect(["we met june 2010", "mom visited may 2018", "saw june 2010"].map((text) => apart(text))).toEqual(["we met | June 2010", "mom visited | May 2018", "saw | June 2010"]));
  // What is beside a date that counts from now is read with it, or nothing is.
  test.each([
    "early last week", "early yesterday", "late last night", "quit early last week", "quit the first week of last month", "moved two weeks after we met last year", "in june, two years ago", "started the job last year in march", "ran on monday last week",
    "moved over the last year", "divorced in the last year", "dinner yesterday at 7", "dinner last night at seven", "yesterday at 7 we had dinner", "dinner last night around 7", "moved almost ten years ago",
  ])("not in part: %s", (text) => expect(apart(text)).toBe("unclear"));
  // What asks when it is said alone, or could be two things.
  test.each(["got the dog june 09", "got the dog in june 09", "got a job last march", "dinner at 7", "dentist next friday", "black friday", "moved in late june", "on friday i had dinner with sam at 7pm", "flight on monday to rome at 6am",
    "christmas dinner at 7pm", "in june we got married at noon", "in june the year we got married", "in july, the summer we met"])(
    "asks: %s", (text) => expect(apart(text)).toBe("unclear"));
  test.each(["women's march 2017", "bad fall in 2009", "hike with June 2015", "a dog called June 2015", "a cat named Winter 2016"])("a name that a date would take a word from: %s", (text) => expect(apart(text)).toBe("unclear"));
  test("a sentence about the time itself is the title as it is, since it says nothing in pieces", () =>
    expect(["2015 was a hard year", "yesterday was my birthday", "the wedding was in 2015", "the crash of 2008"].map((text) => apart(text)))
      .toEqual(["2015 was a hard year | 2015", "yesterday was my birthday | December 26, 2026", "the wedding was in 2015 | 2015", "the crash of 2008 | 2008"]));
  test.each(["um 2015", "uh, 2015", "pretty sure it was 2015", "ok so 2015", "all of 2015"])("no title: %s", (text) => expect(apart(text)).toBe(`| ${text}`));
  // Plain sentences, as people say them. Whatever is refused above, these are read.
  test.each([
    ["met her in june 2009", "met her | June 2009"],
    ["met her yesterday", "met her | December 26, 2026"],
    ["mom called yesterday", "mom called | December 26, 2026"],
    ["dad called today", "dad called | December 27, 2026"],
    ["she called in june 2015", "she called | June 2015"],
    ["i married her in 2009", "i married her | 2009"],
    ["i proposed to her june 3 2015", "i proposed to her | June 3, 2015"],
    ["kissed her last night", "kissed her | the night of December 26, 2026"],
    ["came in second in june 2010", "came in second | June 2010"],
    ["got the part in june 2015", "got the part | June 2015"],
    ["survived the first half yesterday", "survived the first half | December 26, 2026"],
    ["went out for the weekend in june 2015", "went out for the weekend | June 2015"],
    ["moved back in 2010", "moved back | 2010"],
    ["came back in 2015", "came back | 2015"],
    ["moved back in with my parents in june 2018", "moved back in with my parents | June 2018"],
    ["moved back in with mom yesterday", "moved back in with mom | December 26, 2026"],
    ["got back in town june 2018", "got back in town | June 2018"],
    ["had a baby march 3 2010", "had a baby | March 3, 2010"],
    ["had a baby march 2010", "had a baby | March 2010"],
    ["got a job march 2010", "got a job | March 2010"],
    ["got a dog spring 2010", "got a dog | spring 2010"],
    ["started a band fall 2009", "started a band | fall 2009"],
    ["adopted a cat march 3 2010", "adopted a cat | March 3, 2010"],
    ["visited a friend march 2010", "visited a friend | March 2010"],
    ["stayed at my aunt's fall 2010", "stayed at my aunt's | fall 2010"],
    ["i moved to denver in like june 2018", "i moved to denver | around June 2018"],
    ["moved to oakland like five years ago", "moved to oakland | around 2021"],
    ["met on tuesday", "met | December 22, 2026"],
    ["stopped smoking in january", "stopped smoking | January 2026"],
    ["dinner with Sam at 7pm", "dinner with Sam | December 26, 2026 at 7 PM"],
    ["got married in june", "got married | June 2026"],
    ["hiked 14 miles on Saturday", "hiked 14 miles | December 26, 2026"],
    ["opened presents dec 25", "opened presents | December 25, 2026"],
    ["lunch at noon", "lunch | December 27, 2026 at 12 PM"],
    ["in march i met sam", "i met sam | March 2026"],
    ["on tuesday, met sam", "met sam | December 22, 2026"],
    ["saw the eclipse sunday night", "saw the eclipse | the night of December 20, 2026"],
    ["starting a new job in january", "starting a new job | January 2026"],
    ["born on june 14 1991 in boston", "born in boston | June 14, 1991"],
    ["my brother was born in june 1991", "my brother was born | June 1991"],
    ["emma was born last month", "emma was born | November 2026"],
    ["moved to denver in june of 2018", "moved to denver | June 2018"],
    ["moved in with sarah in june 2018", "moved in with sarah | June 2018"],
    ["moved in in march 2019", "moved in | March 2019"],
    ["in june 2018 i moved to denver and started a new job", "i moved to denver and started a new job | June 2018"],
    ["i moved to denver in june 2018 with my girlfriend", "i moved to denver with my girlfriend | June 2018"],
    ["went to the beach yesterday with emma", "went to the beach with emma | December 26, 2026"],
    ["yesterday we went to the beach", "we went to the beach | December 26, 2026"],
    ["went for a run yesterday morning", "went for a run | the morning of December 26, 2026"],
    ["had lunch with dad at the diner yesterday", "had lunch with dad at the diner | December 26, 2026"],
    ["yesterday, lunch with dad", "lunch with dad | December 26, 2026"],
    ["finished my thesis today", "finished my thesis | December 27, 2026"],
    ["two days ago saw the eclipse", "saw the eclipse | December 25, 2026"],
    ["saw the eclipse the day before yesterday", "saw the eclipse | December 25, 2026"],
    ["saw the eclipse three weeks ago", "saw the eclipse | around December 6, 2026"],
    ["concert last night at the greek", "concert at the greek | the night of December 26, 2026"],
    ["great dinner last night with tom", "great dinner with tom | the night of December 26, 2026"],
    ["camping last weekend with emma", "camping with emma | December 19, 2026 to December 20, 2026"],
    ["last summer we went camping in yosemite", "we went camping in yosemite | summer 2026"],
    ["broke my arm last fall", "broke my arm | autumn 2026"],
    ["started painting early last year", "started painting | early 2025"],
    ["started painting at the end of june 2019", "started painting | the end of june 2019"],
    ["we stayed home christmas 2019", "we stayed home | christmas 2019"],
    ["mom turned 60 in may 2019", "mom turned 60 | May 2019"],
    ["graduated from high school june 5 2009", "graduated from high school | June 5, 2009"],
    ["high school 2005-2009", "high school | 2005 to 2009"],
    ["college from fall 2009 to spring 2013", "college | fall 2009, until spring 2013"],
    ["worked at the library from june 2010 to august 2012", "worked at the library | June 2010 to August 2012"],
    ["been with sarah since june 3 2017", "been with sarah | since June 3, 2017"],
    ["lived on oak street until 2004", "lived on oak street | until 2004"],
    ["our wedding was june 3 2019", "our wedding was june 3 2019 | June 3, 2019"],
    ["grandma passed away on october 9th 2012", "grandma passed away | October 9, 2012"],
    ["trip to japan april 3-17 2023", "trip to japan | April 3, 2023 to April 17, 2023"],
    ["two weeks in japan april 2023", "two weeks in japan | April 2023"],
    ["lived in room 12 in 2010", "lived in room 12 | 2010"],
    ["i was broke 2010", "i was broke | 2010"],
    ["we met june 2010", "we met | June 2010"],
    ["mom visited may 2018", "mom visited | May 2018"],
    ["got the dog, i think, in 2009", "got the dog | around 2009"],
    ["got a job in march last year", "got a job | March 2025"],
    ["dinner last night at 7", "dinner | December 26, 2026 at 7 PM"],
    ["we stayed home for christmas 2019", "we stayed home for christmas 2019 | christmas 2019"],
    ["went to rome for the summer of 2019", "went to rome for the summer of 2019 | the summer of 2019"],
    ["went to rome for june 2019", "went to rome for june 2019 | June 2019"],
    ["drove to Utah over christmas 2019", "drove to Utah over christmas 2019 | christmas 2019"],
  ])("read: %s", (text, expected) => expect(apart(text)).toBe(expected));
  test("doubt stays with the date", () => {
    for (const text of ["got the dog, i think, in 2009", "got the dog i think in 2009", "got the dog in 2009, i think"]) expect([text, apart(text)]).toEqual([text, "got the dog | around 2009"]);
  });
  test("an age with no birth on the line has the same title in both orders", () => {
    for (const text of ["when i was 8 we moved to oakland", "we moved to oakland when i was 8"]) {
      expect(readWhen(text, context)).toEqual({ ok: false, reason: "birth", happened: { name: "we moved to oakland", said: "when i was 8" } });
    }
  });
  test("5 june is a day where people say it so", () => {
    expect(apart("got married 5 june 2010")).toBe("unclear");
    expect(apart("got married 5 june 2010", { dayFirst: true })).toBe("got married | June 5, 2010");
  });
  test("for something that has a title, the date keeps all of the words, and none that go stale", () => {
    expect(says("born March 3rd, 1984")).toBe("born March 3rd, 1984");
    expect(says("moved house yesterday")).toBe("moved house December 26, 2026");
    expect(says("college 2008 to 2012")).toBe("college 2008, until 2012");
  });
});

describe("reading words", () => {
  test.each([
    ["just now", "2026-12-27-12-0"],
    ["today", "2026-12-27"],
    ["yesterday", "2026-12-26"],
    ["yesterday evening", "2026-12-26-17..2026-12-26-20"],
    ["last night", "2026-12-26-21..2026-12-27-4"],
    ["this morning", "2026-12-27-5..2026-12-27-11"],
    ["the day before yesterday", "2026-12-25"],
    ["Friday", "2026-12-25"],
    ["on Sunday", "2026-12-20"],
    ["last week", "2026-12-14..2026-12-20"],
    ["last month", "2026-11"],
    ["last year", "2025"],
    ["last summer", "2026-6..2026-8"],
    ["3 days ago", "2026-12-24"],
    ["a few years ago", "~2023"],
    ["ten years ago", "~2016"],
    ["3 years ago", "2023"],
    ["6 months ago", "~2026-6"],
    ["9am today", "2026-12-27-9"],
    ["June 14 at 3pm", "2026-6-14-15"],
    ["this winter", "2026-12..2027-2"],
    ["last winter", "2025-12..2026-2"],
    ["last christmas", "2026-12-25"],
    ["5:30", "2026-12-27-5-30"],
    ["11:59", "2026-12-27-11-59"],
    ["12:30", "2026-12-27-0-30"],
    ["17:30", "2026-12-26-17-30"],
    ["noon", "2026-12-27-12"],
    ["at noon", "2026-12-27-12"],
    ["noon yesterday", "2026-12-26-12"],
    ["yesterday at noon", "2026-12-26-12"],
    ["around noon", "~2026-12-27-12"],
    ["midday on Friday", "2026-12-25-12"],
    ["midnight", "2026-12-27-0"],
    ["yesterday at midnight", "unclear"],
    ["an hour ago", "~2026-12-27-11-0"],
    ["3pm yesterday", "2026-12-26-15"],
    ["yesterday at 3:05 pm", "2026-12-26-15-5"],
    ["at 3pm", "2026-12-26-15"],
    ["9:30 am", "2026-12-27-9-30"],
    ["9am this morning", "2026-12-27-9"],
    ["3am this morning", "2026-12-27-3"],
    ["yesterday evening at 7:30", "2026-12-26-19-30"],
    ["this morning at 9pm", "unclear"],
  ])("near: %s", (text, expected) => expect(covers(text)).toBe(expected));

  test.each([
    ["June 2009", "2009-6"],
    ["june, 2009", "2009-6"],
    ["Jun '09", "2009-6"],
    ["June", "2026-6"],
    ["June 14, 2009", "2009-6-14"],
    ["14 June 2009", "2009-6-14"],
    ["the 14th of June 2009", "2009-6-14"],
    ["6/14/2009", "2009-6-14"],
    ["14/6/2009", "2009-6-14"],
    ["2009-06-14", "2009-6-14"],
    ["2009-06", "2009-6"],
    ["2009, not sure", "~2009"],
    ["2009?", "~2009"],
    ["2009 ?", "~2009"],
    ["June 2009, don't know the day", "2009-6"],
    ["june 2009, don't remember the day or time", "2009-6"],
    ["2009, not sure when it may have been", "~2009"],
    ["2009, not sure when we got married", "~2009"],
    ["2009, can't remember when we bought the house", "~2009"],
    ["june 2009, don't remember what day of the week", "2009-6"],
    ["sometime in 2009, I don't remember when", "~2009"],
    ["June 14 2009 at 3pm", "2009-6-14-15"],
    ["monday march 3 2025 at 9am", "2025-3-3-9"],
    ["Monday, March 3, 2025", "2025-3-3"],
    ["1999 or 2000", "1999..2000"],
    ["march 2025 for two weeks", "2025-3"],
    ["2009 for a few months", "2009"],
    ["mid-june 2009", "2009-6"],
    ["mid june 2009", "2009-6"],
    ["the trip in mid-June 2009", "2009-6"],
    ["the end of june, 2009", "2009-6"],
    ["around early june 2009", "~2009-6"],
    ["late-summer 2009", "2009-6..2009-8"],
    ["the evening of June 14, 2009", "2009-6-14-17..2009-6-14-20"],
    ["2009", "2009"],
    ["'95", "1995"],
    ["98", "1998"],
    ["around 98", "~1998"],
    ["summer 98", "1998-6..1998-8"],
    ["June 98", "1998-6"],
    ["12", "unclear"],
    ["19", "unclear"],
    ["spring break 2008", "2008"],
    ["2008 spring break", "2008"],
    ["spring break, '98", "1998"],
    ["summer camp 1998", "1998"],
    ["graduation, June 2009", "2009-6"],
    ["the first week of June 2009", "2009-6"],
    ["around 2009", "~2009"],
    ["about June 2009", "~2009-6"],
    ["2009ish", "~2009"],
    ["2009, I think", "~2009"],
    ["sometime in 2009", "2009"],
    ["the 90s", "1990..1999"],
    ["in the '90s", "1990..1999"],
    ["the nineties", "1990..1999"],
    ["the 1980s", "1980..1989"],
    ["the 10s", "2010..2019"],
    ["the 2000s", "2000..2009"],
    ["the 1800s", "1800..1899"],
    ["19th century", "1800..1899"],
    ["early 90s", "1990..1993"],
    ["the late 1980s", "1987..1989"],
    ["mid 2009", "2009-5..2009-8"],
    ["summer 2009", "2009-6..2009-8"],
    ["the winter of 2009", "2008-12..2009-2"],
    ["Christmas 2009", "2009-12-25"],
    ["Christmas", "2026-12-25"],
    ["300 BC", "-299"],
    ["between 2003 and 2007", "2003..2007"],
  ])("one date: %s", (text, expected) => expect(covers(text)).toBe(expected));

  test.each([
    ["2003 to 2007", "2003 > 2007"],
    ["from 2003 to 2007", "2003 > 2007"],
    ["2003-2007", "2003 > 2007"],
    ["98 to 02", "1998 > 2002"],
    ["Early june to early july 2009", "2009-6 > 2009-7"],
    ["mid-june to mid-july 2009", "2009-6 > 2009-7"],
    ["late november to early january 2010", "2009-11 > 2010-1"],
    ["june-july 2009", "2009-6 > 2009-7"],
    ["June 98 to August", "1998-6 > 1998-8"],
    ["June to August 98", "1998-6 > 1998-8"],
    ["June '98 to August", "1998-6 > 1998-8"],
    ["98 to 99", "1998 > 1999"],
    ["since 98", "1998 > ongoing"],
    ["2003 – 2007", "2003 > 2007"],
    ["2003-07", "2003 > 2007"],
    ["June 2009 to August", "2009-6 > 2009-8"],
    ["June 3, 2009 to June 9", "2009-6-3 > 2009-6-9"],
    ["June 3, 2009 to 9", "2009-6-3 > 2009-6-9"],
    ["june 5-9 2023", "2023-6-5 > 2023-6-9"],
    ["June 5-9, 2023", "2023-6-5 > 2023-6-9"],
    ["june 28-july 3 2023", "2023-6-28 > 2023-7-3"],
    ["December 2009 to January", "2009-12 > 2010-1"],
    ["march 2003 to 07", "2003-3 > 2007"],
    ["nov to feb 2010", "2009-11 > 2010-2"],
    ["december to february 2009", "2008-12 > 2009-2"],
    ["christmas 2009 to new year's", "2009-12-25 > 2010-1-1"],
    ["christmas to new year's", "2025-12-25 > 2026-1-1"],
    ["2009, still here", "2009 > ongoing"],
    ["november to february", "2025-11 > 2026-2"],
    ["june to august", "2026-6 > 2026-8"],
    ["1998 to 02", "1998 > 2002"],
    ["1200 to 800 bc", "-1199 > -799"],
    ["since 2003, not sure", "~2003 > ongoing"],
    ["2015 to today", "2015 > ongoing"],
    ["June 2009 until the present", "2009-6 > ongoing"],
    ["June to August 2009", "2009-6 > 2009-8"],
    ["June 3 to 9, 2009", "2009-6-3 > 2009-6-9"],
    ["around 2003 to 2007", "~2003 > 2007"],
    ["1998 and still going", "1998 > ongoing"],
    ["1998, still going", "1998 > ongoing"],
    ["since 1998", "1998 > ongoing"],
    ["since June 1998", "1998-6 > ongoing"],
    ["since about 1998", "~1998 > ongoing"],
    ["1998 to now", "1998 > ongoing"],
    ["from 1998 to the present", "1998 > ongoing"],
    ["from 2003", "2003 > unknown"],
    ["from 2003, I don't remember when it ended", "2003 > unknown"],
    ["from 2003, don't remember for how long", "2003 > unknown"],
    ["2003 to ?", "2003 > unknown"],
    ["until 2015", "unknown > 2015"],
    ["ended 2015", "unknown > 2015"],
    ["it ended in June 2015", "unknown > 2015-6"],
    ["I don't remember to 2015", "unknown > 2015"],
    ["ended in 2015, don't know when it started", "unknown > 2015"],
  ])("a stretch: %s", (text, expected) => expect(covers(text)).toBe(expected));

  describe("a stretch between two times of day", () => {
    test.each([
      // The day is on one side, and is both of theirs.
      ["june 3 2009 9am to 11am", "2009-6-3-9 > 2009-6-3-11"],
      ["9am to 11am june 3 2009", "2009-6-3-9 > 2009-6-3-11"],
      ["june 3 2009, 9:15am - 11:45am", "2009-6-3-9-15 > 2009-6-3-11-45"],
      ["yesterday 8am to 10am", "2026-12-26-8 > 2026-12-26-10"],
      ["yesterday from 8am to 10am", "2026-12-26-8 > 2026-12-26-10"],
      ["around 9am to 11am yesterday", "~2026-12-26-9 > 2026-12-26-11"],
      ["between 9am and 11am yesterday", "2026-12-26-9..2026-12-26-11"],
      ["june 3 2009 evening to 11pm", "2009-6-3-17..2009-6-3-20 > 2009-6-3-23"],
      ["yesterday to 9am", "2026-12-26 > 2026-12-26-9"],
      ["yesterday to 2am", "2026-12-26 > 2026-12-27-2"],
      ["christmas eve to 1am", "2026-12-24 > 2026-12-25-1"],
      // The day is beside the end, before its time.
      ["10pm to june 4 2009 2am", "2009-6-3-22 > 2009-6-4-2"],
      ["10pm to yesterday 2am", "2026-12-25-22 > 2026-12-26-2"],
      // A number no clock of twelve hours has, or right after the date, is a day.
      ["june 3 2009 9am to 15", "2009-6-3-9 > 2009-6-15"],
      ["9am june 3 2009 to 15", "2009-6-3-9 > 2009-6-15"],
      ["june 3 2009 9pm to 4", "2009-6-3-21 > 2009-6-4-4"],
      // Overnight.
      ["last night 10pm to 2am", "2026-12-26-22 > 2026-12-27-2"],
      ["10pm to 2am last night", "2026-12-26-22 > 2026-12-27-2"],
      ["last night 1am to 3am", "2026-12-27-1 > 2026-12-27-3"],
      ["last night 10:30 to 2:30", "2026-12-26-22-30 > 2026-12-27-2-30"],
      ["june 3 2009 11pm to 1am", "2009-6-3-23 > 2009-6-4-1"],
      ["yesterday evening until 2am", "2026-12-26-17..2026-12-26-20 > 2026-12-27-2"],
      ["yesterday 9pm to midnight", "2026-12-26-21 > 2026-12-27-0"],
      ["10pm to 2am today", "2026-12-26-22 > 2026-12-27-2"],
      ["dec 31 2009 10pm to 2am", "2009-12-31-22 > 2010-1-1-2"],
      // With no day, the last time it was over.
      ["9am to 11am", "2026-12-27-9 > 2026-12-27-11"],
      ["9am to 5pm", "2026-12-26-9 > 2026-12-26-17"],
      ["10pm to 2am", "2026-12-26-22 > 2026-12-27-2"],
      ["noon to noon", "2026-12-26-12 > 2026-12-27-12"],
      ["10:15 to 11:45", "2026-12-27-10-15 > 2026-12-27-11-45"],
      // One side says which half of the day, and the other is the nearest to it.
      ["yesterday from 8 to 10am", "2026-12-26-8 > 2026-12-26-10"],
      ["june 3 2009 5 to 7pm", "2009-6-3-17 > 2009-6-3-19"],
      ["june 3 2009 9am to 10", "2009-6-3-9 > 2009-6-3-10"],
      ["noon to 5", "2026-12-26-12 > 2026-12-26-17"],
      ["9:30am to 5:30", "2026-12-26-9-30 > 2026-12-26-17-30"],
      ["5:30 to 7pm", "2026-12-26-17-30 > 2026-12-26-19"],
      // Without spaces.
      ["9am-11am", "2026-12-27-9 > 2026-12-27-11"],
      ["9-11am", "2026-12-27-9 > 2026-12-27-11"],
      ["9:30am–11:30", "2026-12-27-9-30 > 2026-12-27-11-30"],
      ["yesterday 9-11am", "2026-12-26-9 > 2026-12-26-11"],
      ["from noon-5pm yesterday", "2026-12-26-12 > 2026-12-26-17"],
      ["2009-06-14 9am-11am", "2009-6-14-9 > 2009-6-14-11"],
      ["9am-11am june 3 2009", "2009-6-3-9 > 2009-6-3-11"],
      // Beside a part of a day.
      ["this morning 8am to 10am", "2026-12-27-8 > 2026-12-27-10"],
      ["this morning from 8 to 10am", "2026-12-27-8 > 2026-12-27-10"],
      ["8am-10am this morning", "2026-12-27-8 > 2026-12-27-10"],
      ["yesterday evening 6pm to 8pm", "2026-12-26-18 > 2026-12-26-20"],
      ["june 3 2009 in the morning, 8am to 1pm", "2009-6-3-8 > 2009-6-3-13"],
      ["friday night 10pm to 2am", "2026-12-25-22 > 2026-12-26-2"],
      ["10pm to 2am this morning", "2026-12-26-22 > 2026-12-27-2"],
      ["10pm to 1pm yesterday afternoon", "2026-12-25-22 > 2026-12-26-13"],
      ["10pm last night to 2am this morning", "2026-12-26-22 > 2026-12-27-2"],
    ])("%s", (text, expected) => {
      for (const locale of ["en-US", "en-GB"]) {
        // Where people count to 24, 10:30 is in the morning, and no part of a night.
        if (locale === "en-GB" && text.startsWith("last night 10:30")) continue;
        expect(covers(text, { locale })).toBe(expected);
        const read = readWhen(text, { ...context, locale });
        expect(read.ok && parseWhen(read.timing, { zones, now }).ok).toBe(true);
      }
    });

    test.each(["yesterday from 8 to 10", "june 3 from 8 to 10", "yesterday 5:30 to 7:30", "june 3 2009 to 9:30", "9 to 5", "last night 8am to 10am", "dinner 7pm to 9pm",
      "9pm june 3 to 4", "9am june 3 2009 to 11", "9am christmas 2009 to 11", "9am christmas 2009 to 15", "june 3-5pm", "9-5", "9-11 june 2009", "this morning 8pm to 10pm"])(
      "nobody said which half of the day, or which day: %s", (text) => expect(covers(text)).toBe("unclear"));

    test("midnight does not say which half the other side is in", () =>
      expect(covers("yesterday 10:30 to midnight", { locale: "en-GB" })).toBe("2026-12-26-10-30 > 2026-12-27-0"));

    test("later today is still to come", () => expect(covers("1pm to 2pm today")).toBe("ahead"));
    test("a last night in the evening", () => expect(covers("last night at 10pm")).toBe("2026-12-26-22"));

    test("a night on which the clocks change is as long as it was", () => {
      const hours = (text: string) => {
        const read = readWhen(text, context);
        if (!read.ok) throw new Error(text);
        const [start, end] = [read.timing.start, read.timing.end].map((date) => unclippedExtent(date as GivenDate, zones).from);
        return diffSeconds(end!, start!) / 3600;
      };
      expect(hours("march 6 2026 10pm to 6am")).toBe(8);
      expect(hours("march 7 2026 10pm to 6am")).toBe(7);
      expect(hours("october 31 2026 10pm to 6am")).toBe(9);
      expect(hours("november 1 2026 12:30am to 3:30am")).toBe(4);
    });

    test("both ends keep the same zone, at the edge of the week it is kept for", () => {
      for (const day of ["december 19", "december 20"]) {
        const read = readWhen(`${day} 10pm to 2am`, context);
        if (!read.ok || typeof read.timing.start !== "object" || read.timing.end === null || typeof read.timing.end !== "object") throw new Error();
        expect(read.timing.end.from.tz).toBe(read.timing.start.from.tz);
      }
    });
  });

  test("what is on the line gives words a place", () => {
    expect(covers("sometime in college", { known })).toBe("2008..2012");
    expect(says("sometime in college", { known })).toBe("college");
    expect(covers("when I was eight", { known })).toBe("1998-9..1999-9");
    expect(covers("summer when I was eight", { known })).toBe("1999-6..1999-8");
    expect(says("summer when I was eight", { known })).toBe("summer when I was eight");
    expect(covers("when I was 8")).toBe("birth");
    expect(covers("when I was about eight", { known })).toBe("~1998-9..1999-9");
    expect(covers("when I was 8", { known: [{ name: "Born to Run show", timing: { start: y(1985), end: null } }] })).toBe("birth");
    expect(covers("sometime in college")).toBe("unclear");
  });

  test("keeps words that say more than the date, and none that go stale", () => {
    expect(says("the early 90s")).toBe("the early 90s");
    expect(says("around the 90s")).toBe("around the 90s");
    expect(says("last summer")).toBe("summer 2026");
    expect(says("this winter")).toBe("winter 2026–27");
    expect(says("yesterday evening")).toBe("the evening of December 26, 2026");
    expect(says("yesterday")).toBe("December 26, 2026");
    expect(says("around 2009")).toBe("around 2009");
  });

  test.each(["", "  ", "?", "blue", "a while back", "February 30, 2009", "13/13/2009", "when we lived by the lake", "at 3", "25:00", "25", "a year ago today", "June 14 today", "June 2009 to 9", "June 28, 2009 to 3", "june 28 to 3", "dec 30, 2009 to 2", "summer 2009, still in high school", "yesterday 5:30", "to", "from", "until", "- -"])(
    "says so when it cannot read: %p", (text) => expect(typeof timingOf(text)).toBe("string"));

  test("as much as the field holds is read at once, however it repeats itself", () => {
    // The whole field is read again with every letter.
    for (const [first, again, last] of [["june ", "by the end ", "zz june 2009"], ["2009, not sure when ", "it was, ", "x"], ["for ", "a couple of ", "june 2009"], ["june", ", - ", "x 2009"], ["to ", "the ", "x june 2009"], ["we met ", "in 2009 ", "x"], ["born ", "march 3 ", "in x"], ["a ", "yesterday in ", "x"]]) {
      const start = performance.now();
      readWhen(first + again.repeat((200 - first.length - last.length) / again.length) + last, context);
      expect(performance.now() - start).toBeLessThan(200);
    }
  });

  test("whatever it reads can be saved, or is refused in the person's words", () => {
    for (const text of ["2025 to 2031", "2007 to 2003", "today", "this month", "2026", "last night", "the 2020s"]) {
      const read = readWhen(text, context);
      if (!read.ok) throw new Error(text);
      const parsed = parseWhen(read.timing, { zones, now });
      expect([text, parsed.ok ? "fine" : parsed.problem]).toEqual([
        text, { "2025 to 2031": "date_in_future", "2007 to 2003": "ends_before_start" }[text] ?? "fine",
      ]);
    }
  });
});

describe("tapping", () => {
  const labels = (...args: Parameters<typeof offers>) => offers(...args).map(({ steps }) => steps.map(({ label }) => label));
  /** Follows labels from the start, and says where it ends up. */
  function walk(path: string[]) {
    let date = null as ReturnType<typeof justNow> | null;
    for (const label of path) {
      const step = offers(date, context).flatMap(({ steps }) => steps).find((one) => one.label === label);
      if (!step) throw new Error(`No ${label} after ${JSON.stringify(date)}`);
      date = step.date;
    }
    return date!;
  }

  test("goes from a decade to an hour, and every step can be saved", () => {
    const path = ["2000s", "2009", "Jun", "14", "evening", "6 pm", "6:15 PM"];
    for (let n = 1; n <= path.length; n++) {
      const date = walk(path.slice(0, n));
      expect(parseWhen({ start: date, end: null }, { zones, now }).ok).toBe(true);
      expect(trail(date, context).map(({ label }) => label)).toEqual(path.slice(0, n));
    }
    expect(formatTiming({ start: walk(["2000s", "2009", "Jun"]), end: null }, "en-US")).toBe("June 2009");
    expect(formatTiming({ start: walk(["yesterday", "evening"]), end: null }, "en-US")).toBe("the evening of December 26, 2026");
  });

  test("offers nothing that has not happened", () => {
    expect(labels(null, context)[1][0]).toBe("2020s");
    expect(labels(walk(["2020s"]), context)[0]).toEqual(["2020", "2021", "2022", "2023", "2024", "2025", "2026"]);
    expect(labels(walk(["2020s", "2026", "Dec"]), context)[0].at(-1)).toBe("27");
    expect(labels(walk(["today"]), context)).toEqual([["morning", "afternoon"]]);
  });

  test("days stand under their weekdays", () => {
    // June 1, 2009 was a Monday.
    const june = walk(["2000s", "2009", "Jun"]);
    expect(offers(june, context)[0]).toMatchObject({ skip: 1, weekdays: ["S", "M", "T", "W", "T", "F", "S"] });
    expect(offers(june, { ...context, weekStart: 1 })[0]).toMatchObject({ skip: 0, weekdays: ["M", "T", "W", "T", "F", "S", "S"] });
  });

  test("an end is looked for after its start", () => {
    const after = walk(["2000s", "2003"]);
    expect(labels(null, context, { after })).toEqual([
      ["just now", "today", "yesterday"], ["2003", "2004", "2005", "2006", "2007", "2008", "2009", "2010"], ["2020s", "2010s"],
    ]);
  });

  test("words and steps meet: what was typed can be stepped from", () => {
    const read = readWhen("summer 2009", context);
    if (!read.ok || read.timing.start === "unknown") throw new Error();
    expect(trail(read.timing.start, context).map(({ label }) => label)).toEqual(["2000s", "2009", "summer"]);
    expect(labels(read.timing.start, context)).toEqual([["Jun", "Jul", "Aug"]]);
  });

  test("every hour of the day has steps that lead to it", () => {
    for (let hour = 0; hour < 24; hour++) {
      const date = { v: 1 as const, from: { year: 2009, month: 6, day: 15, hour }, about: false };
      for (const one of [date, { ...date, from: { ...date.from, minute: 20 } }]) {
        const steps = trail(one, context);
        expect(steps.at(-1)!.date).toEqual(one);
        expect(steps.map(({ label }) => label)).toContain(hour < 5 || hour > 20 ? "night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening");
      }
    }
  });

  test("a night saved when it still ended at 3 keeps its steps", () => {
    const old = {
      v: 1 as const, from: { year: 2009, month: 6, day: 14, hour: 21 }, to: { year: 2009, month: 6, day: 15, hour: 3 }, about: false,
      said: "the night of June 14, 2009",
    };
    expect(trail(old, context).map(({ label }) => label)).toEqual(["2000s", "2009", "Jun", "14", "night"]);
    expect(trail(old, context).at(-1)!.date).toEqual(old);
    expect(labels(old, context)[0]).toHaveLength(8);
  });

  test("a time after midnight belongs to the night before", () => {
    const read = readWhen("June 15 2009 at 2am", context);
    if (!read.ok || read.timing.start === "unknown") throw new Error();
    expect(trail(read.timing.start, context).map(({ label }) => label)).toEqual(["2000s", "2009", "Jun", "14", "night", "2 am"]);
  });
});

describe("pointing", () => {
  const YEAR = YEAR_SECONDS;
  const at = (iso: string) => fromUnixMs(Date.parse(iso));
  const point = (iso: string, secPerPx: number) => {
    const date = pointed(at(iso), secPerPx, context);
    return date && formatTiming({ start: date, end: null }, "en-US");
  };

  test("is as exact as the zoom", () => {
    expect(point("2026-12-27T19:30:00Z", 1)).toBe("December 27, 2026 at 11:30 AM");
    expect(point("2026-12-26T19:30:00Z", 100)).toBe("December 26, 2026 at 11 AM");
    expect(point("2026-12-20T19:30:00Z", 3000)).toBe("December 20, 2026");
    expect(point("2026-06-20T19:30:00Z", 80_000)).toBe("June 2026");
    expect(point("2009-06-20T19:30:00Z", YEAR / 40)).toBe("2009");
    expect(point("2009-06-20T19:30:00Z", YEAR / 5)).toBe("the 2000s");
    expect(point("1850-06-20T19:30:00Z", YEAR)).toBe("the 1800s");
    expect(point("0850-06-20T19:30:00Z", 10 * YEAR)).toBe("AD 500 to 999");
  });

  test("in deep time says what the ruler says, and no more", () => {
    const after = (years: number, yearsPerPx: number) => {
      const date = pointed(add(BIG_BANG, years * YEAR), yearsPerPx * YEAR, context);
      if (!date) return null;
      expect(parseWhen({ start: date, end: null }, { zones, now }).ok).toBe(true);
      expect(offers(date, context)).toEqual([]);
      return formatTiming({ start: date, end: null }, "en-US");
    };
    expect(after(-1e9, 7e7)).toBeNull();
    expect(after(1e8, 7e7)).toBe("13.787 billion years ago to 12 billion years ago");
    expect(after(0, 1e6)).toBe("The Big Bang");
    expect(after(380_000, 1000)).toBe("380,000 years after the Big Bang");
    expect(after(10 / YEAR, 1 / 60 / YEAR)).toBe("10 seconds after the Big Bang");
    expect(point("-000998-06-20T19:30:00Z", 10 * YEAR)).toBe("1000 BC to 501 BC");
    expect(point("-011500-06-20T19:30:00Z", 1)).toBe("12,000 BC to 11,001 BC");
    expect(after(13.72e9, 1e6)).toBe("100 million years ago to 50 million years ago");
    expect(after(13.72e9, 1e-4)).toBe("66.72 million years ago to 66.71 million years ago");
  });

  const SINCE_YEAR = 365.25 * 86_400;
  const hold = (seconds: number, secPerPx: number, zone = "America/Los_Angeles") => {
    const there = { ...context, zones: { ...zones, viewer: namedZone(zone)! } };
    const at = add(BIG_BANG, seconds);
    const date = pointed(at, secPerPx, there)!;
    expect(parseWhen({ start: date, end: null }, { zones: there.zones, now }).ok).toBe(true);
    const { from, to } = unclippedExtent(date, there.zones);
    return { said: date.said, ends: [from, to].map((end) => diffSeconds(end, at) / secPerPx) as [number, number] };
  };

  test("wherever a finger is near the Big Bang, at any zoom and in any zone, what it means has it in the middle", () => {
    for (const zone of ["America/Los_Angeles", "Pacific/Auckland"]) {
      // From the closest zoom to the widest at which the ruler counts from there.
      for (let secPerPx = 0.001 / 40; secPerPx < 8e6 * SINCE_YEAR; secPerPx *= 1.7) {
        // Close to it, and as far from it as the ruler goes on counting from there.
        for (const px of [0, 3, 14, 40, 111, 230, 380, 1e5, 1e7, ...[1e4, 1e6, 2e8, 1e9].map((years) => (years * SINCE_YEAR) / secPerPx)]) {
          const seconds = px * secPerPx;
          if (seconds > 1.1e9 * SINCE_YEAR) continue;
          const [left, right] = hold(seconds, secPerPx, zone).ends;
          // A date holds no less than a millisecond, which is 40 px at the closest.
          const grain = 0.0011 / secPerPx;
          expect(Math.abs(left + Math.min(13, px))).toBeLessThanOrEqual(2 + grain);
          expect(Math.abs(right - 13)).toBeLessThanOrEqual(2 + grain);
        }
      }
    }
  });

  test("a finger exactly on the Big Bang is a real date west of Greenwich, at every zoom", () => {
    for (let secPerPx = 1e-5; secPerPx < 9e7 * SINCE_YEAR; secPerPx *= 2) hold(0, secPerPx);
  });

  test("across a screen near 1.25 billion years after, every finger counts the way the ruler does", () => {
    for (let years = 1.15e9; years < 1.35e9; years += 1e6) {
      for (const yearsPerPx of [1e-3, 1, 1000, 1e5, 1e6, 5e6]) {
        const view = viewOn(add(BIG_BANG, years * SINCE_YEAR), yearsPerPx * SINCE_YEAR);
        const labels = ticks(view, UTC, "en-US").ticks.flatMap(({ at, label }) => (label === null ? [] : [{ at, label }]));
        const counts = countsFromBigBang(view.center, view.secPerPx);
        for (const x of [0, 60, 195, 330, 390]) {
          const date = pointedAt(add(view.center, (x - 195) * view.secPerPx), view, { ...context, zones: { ...zones, viewer: UTC } });
          if (!date) continue;
          expect(/after the Big Bang|^The Big Bang$/.test(date.said ?? "")).toBe(counts);
          expect(spelled(date, "en-US")).toBeNull();
        }
        expect(caption(view.center, view.secPerPx, UTC, "en-US").includes("after the Big Bang")).toBe(counts);
        expect(labels.length).toBeGreaterThan(0);
      }
    }
  });

  test("it says the nearest, as the tick under it does", () => {
    const [DAY, Y] = [86_400, SINCE_YEAR];
    for (const [seconds, secPerPx, said] of [
      [1.9 * Y, 0.03 * Y, "2 years"], [1.9 * DAY, 0.02 * DAY, "2 days"], [9 * DAY, 0.1 * DAY, "9 days"], [8.99 * DAY, 0.1 * DAY, "9 days"],
      [14.9, 0.15, "15 seconds"], [235, 2, "4 minutes"], [Y, 0.01 * Y, "1 year"], [365 * DAY, DAY, "1 year"], [59.7, 0.5, "1 minute"],
      [0.005, 2.5e-5, "0.005 seconds"], [0.052, 1e-3, "0.05 seconds"], [0.96, 0.01, "1 second"], [0.9992, 4e-4, "1 second"], [0.1, 0.004, "0.1 seconds"], [1.4 * Y, 0.005 * Y, "1 year 150 days"],
      [94.6 * Y, 0.2 * Y, "95 years"], [94.6 * Y, 0.77 * Y, "90 years"], [380_000 * Y, 1000 * Y, "380,000 years"], [17.3e6 * Y, 1e4 * Y, "17.3 million years"],
      // The ruler's "minute 30", a second hour in.
      [5400, 60 / 26, "1 hour 30 minutes"], [90, 1 / 26, "1 minute 30 seconds"], [1.5 * DAY, 3600 / 26, "1 day 12 hours"], [7.5, 0.1 / 26, "7.5 seconds"],
      [5400, 7200 / 26, "2 hours"], [380_000 * Y + 90.25 * DAY, 3600 / 26, "380,000 years 90 days 6 hours"],
      // A hair before a year begins.
      [5 * Y - 0.0253, 0.0487 / 26, "5 years"],
      // Too close to the light for a finger to tell from it.
      [180, 7200 / 26, "up to 1 hour"],
    ] as const) expect(hold(seconds, secPerPx).said).toBe(`${said} after the Big Bang`);
  });

  /** The seconds that words made of units name. */
  const named = (words: string) => {
    const parts = [...words.matchAll(/([\d.,]+)( million| billion)? (year|day|hour|minute|second)s?/g)].map(([, digits, large, unit]) => {
      const size = { year: SINCE_YEAR, day: 86_400, hour: 3600, minute: 60, second: 1 }[unit as "year"] * (large === " billion" ? 1e9 : large ? 1e6 : 1);
      return Number(digits.replaceAll(",", "")) * size;
    });
    return parts.reduce((sum, seconds) => sum + seconds, 0);
  };

  test("from a millisecond to a billion years, the words name a time that is stored, as finely as a finger tells and no more", () => {
    const utc = { ...context, zones: { ...zones, viewer: UTC } };
    let looked = 0;
    for (let seconds = 0.001; seconds < 1e9 * SINCE_YEAR; seconds *= 1.13) {
      for (let finger = 0.00066; finger < seconds * 60; finger *= 1.37) {
        const at = add(BIG_BANG, seconds);
        if (!countsFromBigBang(at, finger / 26) || seconds < finger / 52) continue;
        const date = pointed(at, finger / 26, utc)!;
        const { from, to } = unclippedExtent(date, utc.zones);
        const said = date.said!;
        const time = named(said);
        const wide = Math.max(0.001, diffSeconds(to, from));
        // Years here and a calendar's differ by a day in 130 years, and one number this large rounds.
        const slack = wide * 1e-6 + seconds * 1e-15;
        const there = said.startsWith("up to") ? to : add(from, diffSeconds(to, from) / 2);
        if (Math.abs(time - diffSeconds(there, BIG_BANG)) > wide / 2 + slack) throw new Error(`${seconds} by ${finger}: ${said}`);
        // Told in the steps of the ruler's finest ticks a finger can tell apart.
        const step = [1, 5, 10, 50, 100, 500].map((n) => n / 1000).concat(1, 5, 15, 30, 60, 300, 900, 1800, 3600, 10_800, 21_600, 43_200)
          .concat([1, 5, 10, 50, 100].map((n) => n * 86_400), Array.from({ length: 19 }, (_, i) => (i % 2 ? 5 : 1) * 10 ** Math.floor(i / 2) * SINCE_YEAR))
          .findLast((n) => n <= wide * 1.000001)!;
        const within = step < SINCE_YEAR ? time % SINCE_YEAR : time;
        const off = Math.abs(within / step - Math.round(within / step)) * step;
        if (off > slack + step * 1e-6) throw new Error(`${seconds} by ${finger}: ${said} is finer than ${step}`);
        expect(spelled(date, "en-US")).toBeNull();
        looked++;
      }
    }
    expect(looked).toBeGreaterThan(10_000);
  });

  test("a date there is told as the ruler tells it, even beside words nobody could read", () => {
    const date = pointed(add(BIG_BANG, 7), 0.03, context)!;
    expect(spelled({ ...date, said: "when it all began" }, "en-US")).toBe("7 seconds after the Big Bang");
    expect(spelled(date, "en-US")).toBeNull();
    const first = pointed(BIG_BANG, 1000 * SINCE_YEAR, context)!;
    expect(spelled({ ...first, said: "when it all began" }, "en-US")).toBe("up to 10,000 years after the Big Bang");
  });

  test("a date from before the Big Bang is looked for where the line starts, and no closer than anything else", () => {
    const read = readWhen("13,950,000,000 bc", context);
    if (!read.ok) throw new Error();
    const gaze = lookAt(read.timing, viewOn(now, 1), zones, now)!;
    expect(diffSeconds(add(now, diffSeconds(gaze.offset, { day: 0, sec: 0 })), BIG_BANG)).toBeCloseTo(0, -3);
    expect(gaze.secPerPx).toBeGreaterThan(1);
  });

  test("looking at a second there does not draw back to minutes", () => {
    const date = pointed(add(BIG_BANG, 1), 0.01, context)!;
    const view = { center: add(BIG_BANG, 2.9), secPerPx: 0.01, width: 390 };
    expect(lookAt({ start: date, end: null }, view, zones, now)!.secPerPx).toBeLessThan(0.02);
  });

  test("the button means the time in view only where someone could have lived it", () => {
    const look = (iso: string, secPerPx: number) => looked(at(iso), secPerPx, context)?.from.year ?? null;
    expect(look("2009-06-20T19:30:00Z", YEAR / 40)).toBe(2009);
    expect(look("1950-06-20T19:30:00Z", YEAR / 5)).toBe(1950);
    expect(look("1226-06-20T19:30:00Z", YEAR / 40)).toBeNull();
    expect(look("1950-06-20T19:30:00Z", YEAR)).toBeNull();
    expect(looked(BIG_BANG, 1, context)).toBeNull();
  });

  test("keeps the zone for this week only: an older time could have been anywhere", () => {
    expect(pointed(at("2026-12-26T19:30:00Z"), 100, context)!.from.tz).toBe("America/Los_Angeles");
    expect(pointed(at("2009-06-20T19:30:00Z"), 1, context)!.from).toEqual({ year: 2009, month: 6, day: 20, hour: 12, minute: 30 });
  });

  test("near the dot is now, and past it is nothing", () => {
    expect(pointed(at("2026-12-27T19:00:00Z"), 1000, context)).toEqual(justNow(context));
    expect(pointed(at("2026-12-28T20:00:00Z"), 1000, context)).toBeNull();
  });

  test("can always be saved", () => {
    for (let back = 100; back < 4e17; back *= 3.7) {
      for (const share of [30, 100, 300]) {
        const then = { day: now.day - Math.floor(back / 86400), sec: 0 };
        const date = pointed(then, back / share, context);
        expect(date && parseWhen({ start: date, end: null }, { zones, now }).ok).toBe(true);
      }
    }
  });
});
