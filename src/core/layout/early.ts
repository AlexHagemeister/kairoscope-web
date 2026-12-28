// Seconds from now, in two parts where one number is too coarse. Close to the Big Bang a number that
// large steps by 64, so a person's own entries of the first minute would all fall on one instant.
// There, what the rounding lost is kept beside it. Everywhere else that part is 0 and changes nothing.

import { BIG_BANG_YEARS_AGO, diffSeconds, add, moment, YEAR_SECONDS, type Moment } from "../time";

export interface Time {
  /** Rounded, as one number holds it. In order, and good enough wherever a minute does not matter. */
  readonly seconds: number;
  /** What to add to it. */
  readonly rest: number;
}

/** A little further from the Big Bang than the ruler ever counts from it: only there is a date this old exact. */
const EARLY = (1.35e9 - BIG_BANG_YEARS_AGO) * YEAR_SECONDS;

export const isEarly = (seconds: number) => seconds < EARLY;

/** `by` seconds after `time`. */
export function shift({ seconds: from, rest }: Time, by: number): Time {
  const all = by + rest;
  const seconds = from + all;
  return { seconds, rest: isEarly(seconds) ? all - (seconds - from) : 0 };
}

export function timeOf(at: Moment, epoch: Moment): Time {
  const seconds = diffSeconds(at, epoch);
  return isEarly(seconds) ? shift({ seconds: diffSeconds({ day: at.day, sec: 0 }, { day: epoch.day, sec: 0 }), rest: 0 }, at.sec - epoch.sec) : { seconds, rest: 0 };
}

export function momentOf({ seconds, rest }: Time, epoch: Moment): Moment {
  return isEarly(seconds) ? add(moment(epoch.day, seconds), epoch.sec + rest) : add(epoch, seconds);
}

/** Seconds from `a` to `b`. Negative when `b` is earlier. */
export const between = (a: Time, b: Time) => b.seconds - a.seconds + (b.rest - a.rest);
