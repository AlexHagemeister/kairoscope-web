import { YEAR_SECONDS, yearLabel, type GivenDate, type SinceDate } from "../time";

/**
 * How the curated history writes its dates.
 *
 * The range carries the certainty: it is what the source allows, or the rounding of the one round
 * figure the source gives ("3.6 million years ago"), so a bare year never claims to be exact.
 * `about` is not used, because its soft margin on a year is one year, and "around 3000 BC" is far
 * looser than that. `said` is the plain way to say a wide range, and is what the screen shows.
 */

/**
 * Counted back from 2000, the convention of the geologic time scale ("b2k").
 * From a million years up, 2,000 years is far below any rounding, and adding it
 * would only put false digits in the number.
 */
const yearsAgo = (n: number) => (n >= 1e6 ? -n : 2000 - n);

/** A deep-time date: the oldest and youngest it could be, and how to say it. */
export const ago = (oldest: number, youngest: number, said: string): GivenDate => ({
  v: 1,
  from: { year: yearsAgo(oldest) },
  to: { year: yearsAgo(youngest) },
  about: false,
  said,
});

/** Seconds after the Big Bang: the earliest and latest it could have been, and how to say it. */
export const after = (earliest: number, latest: number, said: string): SinceDate => ({ after: [earliest, latest], said });

/** The same in years. */
export const yearsAfter = (earliest: number, latest: number, said: string): SinceDate =>
  after(earliest * YEAR_SECONDS, latest * YEAR_SECONDS, said);

/** Millions of years ago. */
export const mya = (oldest: number, youngest: number, said: string): GivenDate =>
  ago(Math.round(oldest * 1e6), Math.round(youngest * 1e6), said);

/** The year number for a BC year: 1 BC is 0. */
export const bc = (n: number) => 1 - n;

/** "2600 BC", "AD 476", "1492". A small bare number would not read as a year. */
const named = (y: number) => (y > 0 && y < 1000 ? `AD ${y}` : yearLabel(y));

export const year = (y: number): GivenDate => ({
  v: 1,
  from: { year: y },
  about: false,
  ...(y > 0 && y < 1000 ? { said: named(y) } : {}),
});

/** A year the source calls approximate, and how far off it could be on each side. */
export const circa = (y: number, within: number): GivenDate =>
  years(y - within, y + within, `around ${named(y)}`);

/** A range that is a range of possible dates, both ends in the same era. */
export const between = (from: number, to: number): GivenDate =>
  years(from, to, to <= 0 ? `between ${1 - from} and ${yearLabel(to)}` : `between ${named(from)} and ${to}`);

export const years = (from: number, to: number, said: string): GivenDate => ({
  v: 1,
  from: { year: from },
  to: { year: to },
  about: false,
  said,
});

export const month = (y: number, m: number): GivenDate => ({
  v: 1,
  from: { year: y, month: m },
  about: false,
});

/** Gregorian. A date quoted in the Julian calendar is given as its year only. */
export const day = (y: number, m: number, d: number): GivenDate => ({
  v: 1,
  from: { year: y, month: m, day: d },
  about: false,
});
