import { expect, test } from "bun:test";
import { fixedZone, formatTiming, type EntryTiming, type GivenDate, type PartialDate } from "./index";

const on = (year: number, month?: number, more: Partial<GivenDate> = {}): GivenDate =>
  ({ v: 1, from: { year, ...(month && { month }) } as PartialDate, about: false, ...more });

test.each<[EntryTiming["start"], EntryTiming["end"], string]>([
  [on(2009), null, "2009"],
  [on(2009, 6, { about: true }), null, "around June 2009"],
  [on(2009, 6, { said: "the summer it never rained" }), null, "the summer it never rained"],
  [on(2006, 9), on(2010, 5), "September 2006 to May 2010"],
  [on(2003, undefined, { about: true }), on(2006), "around 2003 to 2006"],
  [on(1990, undefined, { to: { year: 1999 } }), on(2005), "1990 to 1999, until 2005"],
  [on(2011, 6, { said: "when we got the dog" }), on(2015), "when we got the dog, until 2015"],
  [on(2017, 8), "ongoing", "since August 2017"],
  [on(2007), "unknown", "from 2007"],
  ["unknown", on(1999, undefined, { about: true }), "until around 1999"],
  ["unknown", "ongoing", "still going"],
  [on(1990, undefined, { to: { year: 1999 } }), "unknown", "began 1990 to 1999"],
  [on(1990, undefined, { to: { year: 1999 } }), "ongoing", "began 1990 to 1999, still going"],
  ["unknown", on(1990, undefined, { to: { year: 1999 } }), "ended 1990 to 1999"],
  [on(1990, undefined, { to: { year: 1999 }, said: "the nineties" }), "ongoing", "since the nineties"],
  [on(2009), on(2009), "2009"],
])("%o to %o", (start, end, words) => {
  expect(formatTiming({ start, end }, "en-US")).toBe(words);
});

test("a clock time from somewhere else says whose it is, going by both clocks at that moment", () => {
  // Seven hours behind in summer, eight in winter.
  const viewer = { offsetAt: ({ day }: { day: number }) => (day % 365 < 80 || day % 365 > 310 ? -8 : -7) * 3600 };
  const zones = { viewer, named: (id: string) => ({ "Pacific/Auckland": fixedZone(12 * 3600), "America/Los_Angeles": viewer })[id] };
  const at = (from: Partial<PartialDate>, more: Partial<GivenDate> = {}): GivenDate => on(2009, 6, { from: { year: 2009, month: 6, day: 14, hour: 15, minute: 32, ...from }, ...more });
  const says = (start: GivenDate, end: EntryTiming["end"] = null) => formatTiming({ start, end }, "en-US", zones).replace(/\u202f/g, " ");
  const here = "June 14, 2009 at 3:32 PM";
  expect(says(at({ tz: "Pacific/Auckland", offsetMin: 720 }))).toBe(`${here}, Auckland time`);
  expect(says(at({ offsetMin: 720 }))).toBe(`${here}, 19 hours ahead of here`);
  expect(says(at({ offsetMin: -450 }))).toBe(`${here}, 30 minutes behind here`);
  expect(says(at({ offsetMin: 330 }))).toBe(`${here}, 12 hours and 30 minutes ahead of here`);
  // At home, whatever the season, and where no zone was given.
  for (const date of [at({ offsetMin: -420 }), at({ month: 1, offsetMin: -480 }), at({ tz: "America/Los_Angeles" }), at({})]) expect(says(date)).not.toMatch(/time|here/);
  expect(says(at({ offsetMin: 720 }, { said: "after lunch" }))).toBe("after lunch");
  expect(says(at({ tz: "Pacific/Auckland" }), at({ tz: "Pacific/Auckland", hour: 17 }))).toBe(`${here} to June 14, 2009 at 5:32 PM, Auckland time`);
  expect(says(at({ tz: "Pacific/Auckland" }), at({ day: 16 }))).toBe(`${here}, Auckland time, until June 16, 2009 at 3:32 PM`);
});
