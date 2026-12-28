// Counting forward from the Big Bang: "380,000 years after the Big Bang".
//
// How long ago it was is uncertain by about 20 million years. How long after it the first things
// happened is known far better. So near it the ruler and the caption count from it, and every zoom
// there has something true to read. Years here are 365.25 days, with no months and no time of day.

import { daysFromCivil } from "./civil";
import { bigNumber, bigNumberStep, grouped, MILLION, YEAR_SECONDS } from "./numbers";
import { DAY_SECONDS, diffSeconds, moment, type Moment } from "./moment";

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

/** 0 where time is counted back from now, 1 where it is counted from the Big Bang, and a fade between. */
export function sinceWeight(center: Moment, secPerPx: number): number {
  return (
    falling(secondsSince(center) / YEAR_SECONDS, NEAR_YEARS) * falling(secPerPx / YEAR_SECONDS, CLOSE_YEARS_PER_PX)
  );
}

export const countsFromBigBang = (center: Moment, secPerPx: number) => sinceWeight(center, secPerPx) > 0.5;

// --- the ruler ---

export type SinceTier = { readonly interval: number } & (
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

/** "380,000 years", "1.2 million years". */
function countYears(years: number): string {
  const deep = years >= MILLION && years % bigNumberStep(years) === 0;
  return deep ? `${bigNumber(years)} years` : count(years, "year");
}

/** Closer than this, two labels like "500 million years" have no room side by side. */
const ROOM_FOR_YEARS_PX = 140;

/**
 * "3 minutes" where that is the whole distance from the Big Bang. Further on, "day 12" or "hour 6",
 * the part of it this tick counts, as a clock's tick says "3 pm" and not the date.
 */
export function sinceLabel(tier: SinceTier, { index, year }: SinceMark, spacing: number): string {
  if (tier.kind === "years") {
    // Then "500 million", and the caption says of what. Thinning them out instead would often leave
    // none on the screen, since the Big Bang has labels on one side only.
    return tier.years >= MILLION && spacing < ROOM_FOR_YEARS_PX ? bigNumber(year) : countYears(year);
  }
  const ms = index * tier.ms;
  if (ms === 0) return countYears(year);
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

/**
 * What a finger points at, which covers this many seconds. To the nearest, so it agrees with the tick
 * under the finger, and "about" where the nearest is not under it. The caption rounds down instead,
 * because it follows time as it passes.
 */
export function sinceWords(at: Moment, finger: number): string {
  const seconds = secondsSince(at);
  if (seconds < finger / 50) return "The Big Bang";
  const [nearest, words] = nearestTo(seconds, finger);
  return `${Math.abs(nearest - seconds) > finger / 2 ? "about " : ""}${words} after the Big Bang`;
}

function nearestTo(seconds: number, finger: number): [seconds: number, words: string] {
  if (Math.round((seconds * SEC) / DAY) >= 365) {
    const step = Math.max(1, 10 ** Math.floor(Math.log10(finger / YEAR_SECONDS / 10)));
    const years = Math.max(1, Math.round(seconds / YEAR_SECONDS / step)) * step;
    return [years * YEAR_SECONDS, countYears(years)];
  }
  // 59.7 seconds is a minute, so a unit begins where the next one down rounds up to it.
  const unit = UNITS.find(({ ms }, i) => {
    const smaller = UNITS[i + 1]?.ms ?? 1;
    return Math.round((seconds * SEC) / smaller) * smaller >= ms;
  });
  if (unit) {
    const units = Math.round((seconds * SEC) / unit.ms);
    return [(units * unit.ms) / SEC, count(units, unit.name)];
  }
  const digits = Math.max(1, Math.ceil(-Math.log10(finger)));
  const part = Number(seconds.toFixed(digits));
  return part > 0 ? [part, part === 1 ? "1 second" : `${part.toFixed(digits).replace(/0+$/, "")} seconds`] : [seconds, `less than ${(10 ** -digits).toFixed(digits)} seconds`];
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
