// Pointing at the line: the place says when, and the zoom says how exactly. No finger can point at a
// day on a screen that shows a century, so the date is only as fine as what a finger can tell apart.

import {
  add, BIG_BANG, caption, civilFromDays, countsFromBigBang, givenAt, latest, toLocal, UTC, YEAR_SECONDS,
  type GivenDate, type Moment, type Precision,
} from "../time";
import { compare, inYears, isAhead, isDeep, isHere, justNow, range, today, type WhenContext } from "./build";

/** The finest unit at least this wide is the one a finger means. */
const FINGER_PX = 26;
/** A finger this close to the dot means now. */
const NOW_PX = 22;

const DAY = 86400;
const UNITS: readonly [Precision, number][] = [
  ["minute", 60], ["hour", 3600], ["day", DAY], ["month", 30 * DAY], ["year", YEAR_SECONDS],
];

/** Counts of years that read as one stretch. After a century they need not be as round to be plain. */
const stretches = function* () {
  yield 10;
  for (let count = 100; ; count *= 10) yield* [count, 2 * count, 5 * count];
};

/** What a finger at `at` means, or null where nothing has happened yet, or before anything did. */
export function pointedAt(at: Moment, secPerPx: number, context: WhenContext): GivenDate | null {
  const { now, zones, tz, locale } = context;
  const ahead = (at.day - now.day) * DAY + (at.sec - now.sec);
  if (Math.abs(ahead) <= NOW_PX * secPerPx) return justNow(context);
  if (compare(at, now) > 0 || compare(at, BIG_BANG) < 0) return null;
  const least = FINGER_PX * secPerPx;
  const { day } = toLocal(at, zones.viewer);
  const { year } = civilFromDays(day);
  // The ruler counts from the Big Bang there, so the words do too: no calendar reaches that far.
  const said = countsFromBigBang(at, secPerPx) ? caption(at, secPerPx, zones.viewer, locale) : undefined;
  if (said && least < YEAR_SECONDS) return { ...underFinger(at, least), said };
  const unit = UNITS.find(([, seconds]) => seconds >= least);
  if (unit && (said || !isDeep(year))) {
    const date = givenAt(at, unit[0], zones.viewer, tz);
    if (!said && !isHere(day, context)) {
      delete date.from.tz;
      delete date.from.offsetMin;
    }
    return isAhead(date, context) ? null : { ...date, ...(said && { said }) };
  }
  // Long ago is told to the thousand years, and millions of years ago to the ten thousand.
  const finest = Math.max(least / YEAR_SECONDS, said || !isDeep(year) ? 0 : year < -1e6 ? 10_000 : 1000);
  let count = 0;
  for (count of stretches()) if (count >= finest) break;
  // There is no year 0, so a thousand years BC end with 1 BC and begin with 1000 BC.
  const bc = year <= 0 ? 1 : 0;
  const first = Math.floor((year - bc) / count) * count + bc;
  const begins = civilFromDays(BIG_BANG.day).year;
  const from = Math.max(first, begins);
  return inYears(from, first + count - from, said ?? sayYears(first, count));
}

/**
 * What a finger covers in the first year of all. No hour or day of a calendar began there, so it is a
 * stretch with the finger in the middle, on one clock, because it happened once and not in each time zone.
 */
function underFinger(at: Moment, seconds: number): GivenDate {
  const unit = seconds < 30 ? "ms" : seconds < 1800 ? "second" : "minute";
  const [from, to] = [-seconds / 2, seconds / 2].map((away) => givenAt(latest(BIG_BANG, add(at, away)), unit, UTC).from);
  return range(from, to);
}

/** Longer ago than this, nobody means their own life. */
const LIFE_YEARS = 120;

/**
 * What the button that adds something means while this is in the middle of the screen: that time, if
 * a person could have lived it and it can be told from the present. Otherwise null, for now.
 */
export function lookedAt(at: Moment, secPerPx: number, context: WhenContext): GivenDate | null {
  const date = pointedAt(at, secPerPx, context);
  if (!date || date.from.year < today(context).year - LIFE_YEARS) return null;
  return (date.to ?? date.from).year - date.from.year < 10 ? date : null;
}

/** "the 1990s", "the 1800s". Longer stretches read better as their two years. */
function sayYears(first: number, count: number): string | undefined {
  return first > 0 && (count === 10 || count === 100) ? `the ${first}s` : undefined;
}
