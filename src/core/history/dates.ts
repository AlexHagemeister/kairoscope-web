import type { GivenDate } from "./given-date";

/**
 * How the curated history writes its dates.
 *
 * Certainty is carried by the date itself. A range is what the source allows.
 * `about` is a single year the source itself calls approximate. When a source
 * gives one round figure for deep time ("3.6 million years ago"), the range is
 * the rounding of that figure, so a bare integer year never claims to know the
 * exact one.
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

/** Millions of years ago. */
export const mya = (oldest: number, youngest: number, said: string): GivenDate =>
  ago(Math.round(oldest * 1e6), Math.round(youngest * 1e6), said);

/** The year number for a BC year: 1 BC is 0. */
export const bc = (n: number) => 1 - n;

export const year = (y: number): GivenDate => ({ v: 1, from: { year: y }, about: false });

export const around = (y: number): GivenDate => ({ v: 1, from: { year: y }, about: true });

export const years = (from: number, to: number, said?: string): GivenDate => ({
  v: 1,
  from: { year: from },
  to: { year: to },
  about: false,
  ...(said === undefined ? {} : { said }),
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
