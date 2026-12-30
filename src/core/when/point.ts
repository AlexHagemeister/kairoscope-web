// Pointing at the line: the place says when, and the zoom says how exactly. No finger can point at a
// day on a screen that shows a century, so the date is only as fine as what a finger can tell apart.

import {
  add, atTheBigBang, BIG_BANG, civilFromDays, countsFromBigBang, diffSeconds, givenAt, latest, sinceWords, toLocal, unclippedExtent, UTC, YEAR_SECONDS,
  type GivenDate, type Moment, type Precision, type View,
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

/** Whether a finger there is on the dot. */
export const isOnTheDot = (at: Moment, { secPerPx }: View, now: Moment) => Math.abs(diffSeconds(at, now)) <= NOW_PX * secPerPx;

/** Counts of years that read as one stretch. After a century they need not be as round to be plain. */
const stretches = function* () {
  yield 10;
  for (let count = 100; ; count *= 10) yield* [count, 2 * count, 5 * count];
};

/** What a finger at `at` means in a view, or null where nothing has happened yet, or before anything did. */
export function pointedAt(at: Moment, { center, secPerPx }: View, context: WhenContext): GivenDate | null {
  const { now, zones, tz } = context;
  if (isOnTheDot(at, { center, secPerPx, width: 0 }, now)) return justNow(context);
  if (compare(at, now) > 0 || compare(at, BIG_BANG) < 0) return null;
  const least = FINGER_PX * secPerPx;
  // Where the ruler counts from the Big Bang, this does too, right across the screen: no calendar reaches that far.
  if (countsFromBigBang(center, secPerPx)) {
    const date = underFinger(at, least);
    // The words are kept for good, so they come from what is kept and not from the finger.
    return { ...date, said: atTheBigBang(at, secPerPx) ? "The Big Bang" : sinceWords(unclippedExtent(date, { viewer: UTC, named: () => undefined })) };
  }
  const { day } = toLocal(at, zones.viewer);
  const begins = civilFromDays(BIG_BANG.day).year;
  // West of Greenwich the Big Bang itself is still in the year before.
  const year = Math.max(begins, civilFromDays(day).year);
  const unit = UNITS.find(([, seconds]) => seconds >= least);
  if (unit && !isDeep(year)) {
    const date = givenAt(at, unit[0], zones.viewer, tz);
    if (!isHere(day, context)) {
      delete date.from.tz;
      delete date.from.offsetMin;
    }
    return isAhead(date, context) ? null : date;
  }
  // Long ago is told to the thousand years, and millions of years ago to the ten thousand.
  const finest = Math.max(least / YEAR_SECONDS, !isDeep(year) ? 0 : year < -1e6 ? 10_000 : 1000);
  let count = 0;
  for (count of stretches()) if (count >= finest) break;
  // There is no year 0, so a thousand years BC end with 1 BC and begin with 1000 BC.
  const bc = year <= 0 ? 1 : 0;
  const first = Math.floor((year - bc) / count) * count + bc;
  const from = Math.max(first, begins);
  return inYears(from, first + count - from, sayYears(first, count));
}

/**
 * Which mark of the line a finger is on, for a click as it goes from one to the next: what it means there, and where
 * the ruler counts from the Big Bang, about a finger's width. `fine` counts from tens of years and more, 0, over
 * years, months, days and hours to what is finer still, 5. Null where a finger means nothing.
 */
export function markUnder(at: Moment, view: View, context: WhenContext): { mark: string; fine: number } | null {
  const date = pointedAt(at, view, context);
  if (!date) return null;
  const least = FINGER_PX * view.secPerPx;
  if (countsFromBigBang(view.center, view.secPerPx)) {
    const step = 2 ** Math.ceil(Math.log2(least));
    return { mark: `${step} ${Math.floor(diffSeconds(at, BIG_BANG) / step)}`, fine: finenessOf(least) };
  }
  const unit = isDeep(date.from.year) ? undefined : UNITS.find(([, seconds]) => seconds >= least);
  return { mark: JSON.stringify([date.from, date.to]), fine: finenessOf(unit?.[1] ?? Infinity) };
}
const finenessOf = (seconds: number) => 5 - UNITS.filter(([, unit]) => unit < seconds).length;

/** From this wide, whole years are fine enough to say where a finger is. */
const IN_YEARS = 20 * YEAR_SECONDS;

/**
 * What a finger covers where the ruler counts from the Big Bang: a stretch with the finger in the
 * middle, because no hour, day, or century of a calendar begins there. Its ends are
 * hardly finer than its width calls for. A clock time is on one clock, since it happened once and not in each zone.
 */
function underFinger(at: Moment, seconds: number): GivenDate {
  const ends = [-seconds / 2, seconds / 2].map((away) => latest(BIG_BANG, add(at, away)));
  if (seconds < IN_YEARS) {
    const unit = seconds < 30 ? "ms" : seconds < 1800 ? "second" : seconds < 30 * 3600 ? "minute" : "hour";
    const [from, to] = ends.map((end) => givenAt(end, unit, UTC).from);
    return range(from, to);
  }
  const step = 10 ** Math.floor(Math.log10(seconds / YEAR_SECONDS / 10));
  // Read off the calendar they are saved in. Its years are a little shorter than the ruler's, and over
  // a billion of them that adds up to 20,000.
  const begins = civilFromDays(BIG_BANG.day).year;
  const [first, last] = ends.map((end) => Math.round((civilFromDays(end.day).year - begins) / step) * step);
  return inYears(begins + first, last - first);
}

/** Longer ago than this, nobody means their own life. */
const LIFE_YEARS = 120;

/**
 * What the button that adds something means while this is in the middle of the screen: that time, if
 * a person could have lived it and it can be told from the present. Otherwise null, for now.
 */
export function lookedAt(at: Moment, view: View, context: WhenContext): GivenDate | null {
  const date = pointedAt(at, view, context);
  if (!date || date.from.year < today(context).year - LIFE_YEARS) return null;
  return (date.to ?? date.from).year - date.from.year < 10 ? date : null;
}

/** "the 1990s", "the 1800s". Longer stretches read better as their two years. */
function sayYears(first: number, count: number): string | undefined {
  return first > 0 && (count === 10 || count === 100) ? `the ${first}s` : undefined;
}
