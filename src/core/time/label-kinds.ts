// Which ticks get their names together. Each kind stands between those of the kinds before it (label-row.ts).

import type { Moment } from "./moment";

/** Labels that come in together. */
export interface LabelKind<T, M> {
  readonly tier: T;
  /** Which of the tier's ticks they are, where it is not all that no earlier kind has. */
  readonly has?: (mark: M) => boolean;
  /** How many seconds apart they stand, once all that are like them are there. Their size follows it. */
  readonly apart: number;
  /** How many apart those on the screen stand before they come, on average. They come as that gets wide. */
  readonly before: number;
  /** How many apart two of this kind are, where others like them come later. */
  readonly alone?: number;
  /** How many of the tier's ticks there are to one of them. */
  readonly every: number;
}

export interface LabelMark {
  at: Moment;
  index: number;
}

/** Each kind between those of the last, all of a tier. */
export const inTurn = <T extends { readonly interval: number }>(tiers: readonly T[], before: number): LabelKind<T, LabelMark>[] =>
  tiers.map((tier, i) => ({ tier, apart: tier.interval, before: i === 0 ? before : tiers[i - 1].interval, every: 1 }));

/**
 * What divides a stretch into ten: first one alone, the fourth, then all the even ones, then the odd. Without the first
 * there is a zoom on a phone held upright where the tens are too far apart for two to be on the screen, and the even ones
 * too close together for long words.
 */
export const byTens = <T extends { readonly interval: number }>(tier: T): LabelKind<T, LabelMark>[] => [
  { tier, apart: 2 * tier.interval, before: 10 * tier.interval, alone: 10 * tier.interval, every: 2, has: ({ index }) => Math.abs(index) % 10 === 4 },
  { tier, apart: 2 * tier.interval, before: 5 * tier.interval, every: 2, has: ({ index }) => index % 2 === 0 },
  { tier, apart: tier.interval, before: 2 * tier.interval, every: 1 },
];

/** Minutes in an hour, and seconds in a minute: by thirties, tens, and then as in ten. `fives` has every second tick on a ten. */
export const bySixty = <T extends { readonly interval: number }>(thirties: T, fives: T, ones: T): LabelKind<T, LabelMark>[] => [
  ...inTurn([thirties], 2 * thirties.interval),
  { tier: fives, apart: 2 * fives.interval, before: thirties.interval, every: 2, has: ({ index }) => index % 2 === 0 },
  ...byTens(ones),
];
