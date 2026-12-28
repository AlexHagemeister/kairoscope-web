// An exact instant, and the arithmetic on it. index.ts explains the representation.

export const DAY_SECONDS = 86400;

export interface Moment {
  /** Whole days since 1970-01-01 UTC. Negative before it. */
  readonly day: number;
  /** Seconds into that UTC day, always in [0, 86400). */
  readonly sec: number;
}

/** Builds a Moment from any day and any number of seconds, carrying the overflow into the day. */
export function moment(day: number, sec: number): Moment {
  if (!Number.isSafeInteger(day) || !Number.isFinite(sec)) {
    throw new RangeError(`Not a moment: day ${day}, sec ${sec}`);
  }
  // `%` is exact on doubles, so the whole days and the rest split without error.
  let rest = sec % DAY_SECONDS;
  // Past 1e18 seconds what is left of the subtraction rounds too, and only the whole days count.
  let whole = day + Math.round((sec - rest) / DAY_SECONDS);
  if (rest < 0) {
    whole -= 1;
    rest += DAY_SECONDS;
    // A tiny negative (-1e-12) rounds up to exactly 86400, which is the next day.
    if (rest === DAY_SECONDS) {
      whole += 1;
      rest = 0;
    }
  }
  // Adding 0 turns -0 into 0, so equal moments are equal field by field.
  return { day: whole + 0, sec: rest + 0 };
}

export function add(m: Moment, seconds: number): Moment {
  return moment(m.day, m.sec + seconds);
}

/** Seconds from `b` to `a`. Exact enough for the screen: rounding is relative to the distance. */
export function diffSeconds(a: Moment, b: Moment): number {
  return (a.day - b.day) * DAY_SECONDS + (a.sec - b.sec);
}

/** Negative when `a` is earlier, 0 when equal, positive when later. */
export function compare(a: Moment, b: Moment): number {
  return a.day - b.day || a.sec - b.sec;
}

export function earliest(a: Moment, b: Moment): Moment {
  return compare(a, b) <= 0 ? a : b;
}

export function latest(a: Moment, b: Moment): Moment {
  return compare(a, b) >= 0 ? a : b;
}

const DAY_MS = 86_400_000;

/**
 * The whole milliseconds in a time of day, cut and not rounded, so a clock never reads ahead.
 * 5.862 seconds times 1000 is 5861.999..., so this first clears that noise.
 */
export function wholeMs(sec: number): number {
  return Math.min(DAY_MS - 1, Math.floor(sec * 1000 + 1e-4));
}

/** JavaScript's Date ends here, about 273,000 years either side of 1970. */
const DATE_MAX_MS = 8.64e15;

export function fromUnixMs(ms: number): Moment {
  const day = Math.floor(ms / DAY_MS);
  return moment(day, (ms - day * DAY_MS) / 1000);
}

/** To the nearest millisecond. Throws outside Date's range, where a Date could not hold the answer. */
export function toUnixMs(m: Moment): number {
  const ms = m.day * DAY_MS + Math.round(m.sec * 1000);
  if (Math.abs(ms) > DATE_MAX_MS) throw new RangeError("Outside the range of Date");
  return ms;
}

/** The nearest instant to `m` that Date can hold, in ms. */
export function toUnixMsClamped(m: Moment): number {
  const ms = m.day * DAY_MS + Math.round(m.sec * 1000);
  return Math.min(DATE_MAX_MS, Math.max(-DATE_MAX_MS, ms));
}
