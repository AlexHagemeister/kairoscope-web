import { expect, test } from "bun:test";
import { formatTiming, type EntryTiming, type GivenDate, type PartialDate } from "./index";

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
