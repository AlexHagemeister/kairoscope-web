// Counting forward from the Big Bang: "380,000 years after the Big Bang".
//
// How long ago it was is uncertain by about 20 million years. How long after it the first things
// happened is known far better. So near it the ruler and the caption count from it, and every zoom
// there has something true to read. Years here are 365.25 days, with no months and no time of day.

import { daysFromCivil } from "./civil";
import { bigNumber, bigNumberStep, grouped, MILLION, YEAR_SECONDS, yearsOnTick } from "./numbers";
import { bySix, byTens, bySixty, inTurn, type LabelKind, type LabelMark } from "./label-kinds";
import type { LabelText } from "./label-row";
import { add, DAY_SECONDS, diffSeconds, moment, type Moment } from "./moment";

/**
 * The Big Bang, 13.787 billion years ago, give or take 20 million (Planck 2018). The line starts
 * here, so travel stops here and no tick comes before it.
 */
export const BIG_BANG_YEARS_AGO = 13_787_000_000;
export const BIG_BANG: Moment = moment(daysFromCivil(1 - BIG_BANG_YEARS_AGO, 1, 1), 0);

/** Seconds from the Big Bang to a moment. */
export const secondsSince = (at: Moment) => diffSeconds(at, BIG_BANG);

/** Counting changes over between these two distances from the Big Bang, in years. */
const NEAR_YEARS = [1.2e9, 1.3e9] as const;
/** And between these two zooms, in years a pixel, because the widest views are read from now. */
const CLOSE_YEARS_PER_PX = [9e6, 10e6] as const;

const falling = (value: number, [from, to]: readonly [number, number]) =>
  Math.min(1, Math.max(0, (to - value) / (to - from)));

const nearness = (at: Moment) => falling(secondsSince(at) / YEAR_SECONDS, NEAR_YEARS);

/** 0 where time is counted back from now, 1 where it is counted from the Big Bang, and a fade between. */
export function sinceWeight(center: Moment, secPerPx: number): number {
  return nearness(center) * falling(secPerPx / YEAR_SECONDS, CLOSE_YEARS_PER_PX);
}

/** How time is counted on a screen, all of it, by what is in its middle. */
export const countsFromBigBang = (center: Moment, secPerPx: number) => sinceWeight(center, secPerPx) > 0.5;

/** Whether a time itself is best told from the Big Bang, with no screen to go by. */
export const isNearBigBang = (at: Moment) => nearness(at) > 0.5;

// --- the ruler ---

/** What every tier of a ruler has, on this ladder and the calendar's (ticks.ts). */
export interface Spaced {
  /** The nominal length in seconds. It sets the spacing. */
  readonly interval: number;
}

export type SinceTier = Spaced & (
  | { readonly kind: "within"; readonly ms: number }
  | { readonly kind: "years"; readonly years: number }
);

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const YEAR_MS = YEAR_SECONDS * 1000;

/** Smallest first. Each tier's ticks are also ticks of the one below it, except where a year begins. */
export const SINCE_LADDER: readonly SinceTier[] = [
  ...[
    1, 5, 10, 50, 100, 500,
    SEC, 5 * SEC, 15 * SEC, 30 * SEC,
    MIN, 5 * MIN, 15 * MIN, 30 * MIN,
    HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR,
    DAY, 5 * DAY, 10 * DAY, 50 * DAY, 100 * DAY,
  ].map((ms) => ({ kind: "within", ms, interval: ms / 1000 }) as const),
  ...Array.from({ length: 19 }, (_, i) => (i % 2 ? 5 : 1) * 10 ** Math.floor(i / 2)).map(
    (years) => ({ kind: "years", years, interval: years * YEAR_SECONDS }) as const,
  ),
];

const within = (ms: number) => SINCE_LADDER.find((tier) => tier.kind === "within" && tier.ms === ms)!;
const TENS_OF_YEARS = SINCE_LADDER.filter((tier) => tier.kind === "years" && Number.isInteger(Math.log10(tier.years))).toReversed();

const [[fifties, ...tens], ones] = [10, 1].map((days) => byTens(within(days * DAY)));
/**
 * A year ends in the middle of a stretch, and the last time before it that its neighbors would name is too far from it. So
 * one nearer comes with them, out of a finer tier. `before` is how far apart those stand that they come between.
 */
const last = (tier: number, ms: number, before: number): LabelKind<SinceTier, LabelMark> =>
  ({ tier: within(tier), apart: before / SEC, has: ({ index }) => index * tier === ms });

/** Which of them are named, each kind between those of the one before it. */
export const SINCE_KINDS: readonly LabelKind<SinceTier, LabelMark>[] = [
  ...inTurn(TENS_OF_YEARS.slice(0, 1)),
  ...TENS_OF_YEARS.slice(1).flatMap(byTens),
  // The 200th day is the nearest to the middle of a year.
  { tier: within(100 * DAY), apart: YEAR_SECONDS / 2, has: ({ index }) => index === 2 },
  ...inTurn([within(100 * DAY)]),
  last(10 * DAY, 350 * DAY, 100 * DAY),
  // From the 300th day over the end of the year to the next 50th are 115 days, and not twice 50.
  { ...fifties, apart: 57.5 * DAY_SECONDS },
  tens[0],
  last(DAY, 360 * DAY, 20 * DAY),
  tens[1],
  ...ones.slice(0, 2),
  last(12 * HOUR, 364.5 * DAY, 2 * DAY),
  ...ones.slice(2),
  last(6 * HOUR, 364.75 * DAY, DAY),
  ...inTurn([within(12 * HOUR), within(6 * HOUR)]),
  ...bySix(within(HOUR)),
  ...bySixty([30, 15, 5, 1].map((minutes) => within(minutes * MIN))),
  ...bySixty([30, 15, 5, 1].map((seconds) => within(seconds * SEC))),
  ...[100, 10, 1].flatMap((ms) => byTens(within(ms))),
];

export interface SinceMark {
  at: Moment;
  /** Steps of the tier: from the Big Bang, or from the start of `year` for a tier within a year. */
  index: number;
  year: number;
}

/** The start of a year counted from the Big Bang. In quarter days, because seconds would round. */
function yearStart(year: number): Moment {
  const quarters = year * 1461;
  const days = Math.floor(quarters / 4);
  return moment(BIG_BANG.day + days, BIG_BANG.sec + ((quarters - days * 4) * DAY_SECONDS) / 4);
}

/** A year is no whole number of days, so a tier's last step in it is short. Shorter than this, it goes. */
const SHORTEST = 0.6;

/** Never one at the Big Bang itself: what stands there is not a tick. */
export function* sinceMarks(tier: SinceTier, { from, to }: { from: Moment; to: Moment }): Generator<SinceMark> {
  const firstYear = Math.max(0, Math.floor(secondsSince(from) / YEAR_SECONDS) - 1);
  if (tier.kind === "years") {
    for (let index = Math.max(1, Math.floor(firstYear / tier.years)); ; index++) {
      const at = yearStart(index * tier.years);
      if (diffSeconds(at, to) > 0) return;
      yield { at, index, year: index * tier.years };
    }
  }
  for (let year = firstYear; ; year++) {
    const start = yearStart(year);
    if (diffSeconds(start, to) > 0) return;
    const skipped = Math.floor((diffSeconds(from, start) * 1000) / tier.ms);
    for (let index = Math.max(year === 0 ? 1 : 0, skipped); (index + SHORTEST) * tier.ms <= YEAR_MS; index++) {
      const at = moment(start.day, start.sec + (index * tier.ms) / 1000);
      if (diffSeconds(at, to) > 0) return;
      yield { at, index, year };
    }
  }
}

const UNITS = [
  { name: "day", ms: DAY },
  { name: "hour", ms: HOUR },
  { name: "minute", ms: MIN },
  { name: "second", ms: SEC },
] as const;

const count = (n: number, unit: string) => `${grouped.format(n)} ${unit}${n === 1 ? "" : "s"}`;

/** "380,000", "1.2 million". */
const numberOf = (years: number) =>
  years >= MILLION && years % bigNumberStep(years) === 0 ? bigNumber(years) : grouped.format(years);

/** "380,000 years", "1.2 million years". */
const countYears = (years: number) => `${numberOf(years)} year${years === 1 ? "" : "s"}`;

/**
 * "3 minutes" where that is the whole distance from the Big Bang. Further on, "day 12" or "hour 6",
 * the part of it this tick counts, as a clock's tick says "3 pm" and not the date. From a million years
 * on it is the number alone, and the caption says of what.
 */
export function sinceLabel(tier: SinceTier, { index, year }: SinceMark): LabelText {
  return { text: tier.kind === "years" ? yearsSince(year, tier.years) : withinYear(tier, index, year) };
}

const yearsSince = (year: number, step: number) => (year < MILLION ? countYears(year) : yearsOnTick(year, step));

function withinYear(tier: Extract<SinceTier, { kind: "within" }>, index: number, year: number): string {
  const ms = index * tier.ms;
  if (ms === 0) return yearsSince(year, 1);
  if (ms % SEC !== 0) return `${((ms % MIN) / 1000).toFixed(tier.ms < 10 ? 3 : tier.ms < 100 ? 2 : 1)}s`;
  const at = UNITS.findIndex((unit) => ms % unit.ms === 0);
  const { name, ms: size } = UNITS[at];
  const larger = at === 0 ? Infinity : UNITS[at - 1].ms;
  if (year === 0 && ms < larger) return count(ms / size, name);
  return `${name} ${(ms % larger) / size}`;
}

// --- the caption ---

/** Within half a pixel of it, at any zoom. */
export const atTheBigBang = (at: Moment, secPerPx: number) => secondsSince(at) < secPerPx / 2;

/** Rounded to about a pixel, like the caption everywhere, and never finer than a whole second. */
export function sinceCaption(center: Moment, secPerPx: number): string {
  const seconds = secondsSince(center);
  if (atTheBigBang(center, secPerPx)) return "The Big Bang";
  return `${distance(seconds, secPerPx)} after the Big Bang`;
}

/** No date is stored finer than this. */
const FINEST = 0.001;

/**
 * What a stretch of time is called, such as the one a finger covers. Its middle, to the nearest tick
 * of the finest ruler whose ticks stand no closer than the stretch is wide. So the words always name
 * a time inside it, agree with the tick under the finger, and claim no more than the finger can tell.
 * The caption rounds down instead, because it follows time as it passes.
 */
export function sinceWords({ from, to }: { from: Moment; to: Moment }): string {
  const wide = Math.max(FINEST, diffSeconds(to, from));
  // One that the Big Bang cuts short has no middle that anybody meant.
  const cut = secondsSince(from) <= 0;
  return `${cut ? "up to " : ""}${nearestTo(cut ? to : add(from, diffSeconds(to, from) / 2), wide)} after the Big Bang`;
}

/** In as few units as come within half of `wide`: "2 years", "1 hour 30 minutes". */
function nearestTo(at: Moment, wide: number): string {
  // Whole years and the rest kept apart, because a billion years in seconds has no room for a second.
  let year = Math.floor(secondsSince(at) / YEAR_SECONDS);
  if (diffSeconds(at, yearStart(year)) < 0) year--;
  else if (diffSeconds(at, yearStart(year + 1)) >= 0) year++;
  const rest = diffSeconds(at, yearStart(year)) * SEC;
  // A minute between two moments can come out a hair under 60.
  const tier = SINCE_LADDER.findLast(({ interval }) => interval <= wide * (1 + 1e-6)) ?? SINCE_LADDER[0];
  const enough = (wide * SEC) / 2;

  const step = tier.kind === "years" ? tier.years : 1;
  const years = Math.round((year + rest / YEAR_MS) / step) * step;
  if (years > 0 && (tier.kind === "years" || Math.abs((years - year) * YEAR_MS - rest) <= enough)) return countYears(years);

  const finest = tier.kind === "years" ? YEAR_MS : tier.ms;
  for (const unit of [...UNITS.map(({ ms }) => ms), 1]) {
    const by = Math.max(unit, finest);
    const ms = Math.round(rest / by) * by;
    if (ms > 0 && (unit <= finest || Math.abs(ms - rest) <= enough)) {
      // A hair before a year begins, the rest can round up to all of it.
      return ms >= YEAR_MS ? countYears(year + 1) : inUnits(year, ms);
    }
  }
  return year > 0 ? countYears(year) : inUnits(0, finest);
}

/** "1 year 150 days", "1 minute 0.5 seconds". */
function inUnits(year: number, ms: number): string {
  const parts = year > 0 ? [countYears(year)] : [];
  let left = ms;
  for (const { name, ms: size } of UNITS) {
    const units = size === SEC ? left / SEC : Math.floor(left / size);
    left -= units * size;
    if (units > 0) parts.push(count(units, name));
  }
  return parts.join(" ");
}

function distance(seconds: number, secPerPx: number): string {
  if (seconds < YEAR_SECONDS) {
    const unit = UNITS.find(({ ms }) => seconds * 1000 >= ms);
    return unit ? count(Math.floor((seconds * 1000) / unit.ms), unit.name) : "less than a second";
  }
  const years = seconds / YEAR_SECONDS;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(secPerPx / YEAR_SECONDS)));
  return countYears(step === 1 ? Math.floor(years) : Math.max(step, Math.round(years / step) * step));
}
