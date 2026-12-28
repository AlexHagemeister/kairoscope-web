// Pointing at the line: the place says when, and the zoom says how exactly. No finger can point at a
// day on a screen that shows a century, so the date is only as fine as what a finger can tell apart.

import { civilFromDays, givenAt, toLocal, YEAR_SECONDS, type GivenDate, type Moment, type Precision } from "../time";
import { compare, inYears, isAhead, justNow, type WhenContext } from "./build";

/** The finest unit at least this wide is the one a finger means. */
const FINGER_PX = 26;
/** A finger this close to the dot means now. */
const NOW_PX = 22;

const DAY = 86400;
const UNITS: readonly [Precision, number][] = [
  ["minute", 60], ["hour", 3600], ["day", DAY], ["month", 30 * DAY], ["year", YEAR_SECONDS],
];

/** What a finger at `at` means, or null where nothing has happened yet. */
export function pointedAt(at: Moment, secPerPx: number, context: WhenContext): GivenDate | null {
  const { now, zones, tz } = context;
  const ahead = (at.day - now.day) * DAY + (at.sec - now.sec);
  if (Math.abs(ahead) <= NOW_PX * secPerPx) return justNow(context);
  if (compare(at, now) > 0) return null;
  const least = FINGER_PX * secPerPx;
  const unit = UNITS.find(([, seconds]) => seconds >= least);
  if (unit) {
    const [precision] = unit;
    const date = givenAt(at, precision, zones.viewer, tz);
    return isAhead(date, context) ? null : date;
  }
  const count = 10 ** Math.ceil(Math.log10(least / YEAR_SECONDS));
  const { year } = civilFromDays(toLocal(at, zones.viewer).day);
  const first = Math.floor(year / count) * count;
  return inYears(first, count, sayYears(first, count));
}

/** "the 1990s", "the 1800s". Longer stretches read better as their two years. */
function sayYears(first: number, count: number): string | undefined {
  return first > 0 && (count === 10 || count === 100) ? `the ${first}s` : undefined;
}
