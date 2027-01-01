// Which ticks get their names together. Each kind stands between those of the kinds before it (label-row.ts).

import type { Moment } from "./moment";

/** Labels that come in together, once those before them stand far enough apart. */
export interface LabelKind<T, M> {
  readonly tier: T;
  /** Which of the tier's ticks they are, where it is not all that no earlier kind has. */
  readonly has?: (mark: M) => boolean;
  /** How many seconds apart labels stand once these are there, about. Their size follows it, and so does when the next kind comes. */
  readonly apart: number;
  /** They make way for the next kind, which does not fit around them. */
  readonly leaves?: true;
}

export interface LabelMark {
  at: Moment;
  index: number;
}

/** Each kind between those of the last, all of a tier. */
export const inTurn = <T extends { readonly interval: number }>(tiers: readonly T[]): LabelKind<T, LabelMark>[] =>
  tiers.map((tier) => ({ tier, apart: tier.interval }));

const even = ({ index }: LabelMark) => index % 2 === 0;

/**
 * What divides a stretch into ten, always in even steps: first the half, then every second one in its place, then all. The
 * even ones alone would be too many at once, since they have to come while there are still two others to read.
 */
export const byTens = <T extends { readonly interval: number }>(tier: T): LabelKind<T, LabelMark>[] => [
  { tier, apart: 5 * tier.interval, leaves: true, has: ({ index }) => Math.abs(index) % 10 === 5 },
  { tier, apart: 2 * tier.interval, has: even },
  { tier, apart: tier.interval },
];

/** What divides a half into its quarter and then into thirds: 6 hours by 3, then by 2 in place of that, then all. Six at once would be too many. */
export const bySix = <T extends { readonly interval: number }>(tier: T): LabelKind<T, LabelMark>[] => [
  { tier, apart: 3 * tier.interval, leaves: true, has: ({ index }) => Math.abs(index) % 6 === 3 },
  { tier, apart: 2 * tier.interval, has: even },
  { tier, apart: tier.interval },
];

/** Minutes in an hour, and seconds in a minute: by half, by quarters, then by tens in place of those, and on as in ten. `fives` has every second tick on a ten. */
export const bySixty = <T extends { readonly interval: number }>([thirties, fifteens, fives, ones]: readonly T[]): LabelKind<T, LabelMark>[] => [
  ...inTurn([thirties]),
  { tier: fifteens, apart: fifteens.interval, leaves: true },
  { tier: fives, apart: 2 * fives.interval, has: even },
  ...byTens(ones),
];
