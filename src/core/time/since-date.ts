// A date in the curated history that is known by how long after the Big Bang it was: "about 380,000
// years after". Counted back from now it would be lost, because how long ago the Big Bang was is
// uncertain by 20 million years. A person's entry never holds one: `parseGivenDate` refuses it.

import type { EntryTiming } from "./entry-timing";
import type { Extent } from "./extent";
import type { GivenDate } from "./given-date";
import { add } from "./moment";
import { BIG_BANG } from "./since";

export interface SinceDate {
  /** The earliest and latest it could have been, in seconds after the Big Bang. */
  readonly after: readonly [earliest: number, latest: number];
  /** How to say it. */
  readonly said: string;
}

export type HistoryDate = GivenDate | SinceDate;

/** An entry's timing, or a piece of history's: whatever can stand on the line. */
export interface LineTiming {
  start: HistoryDate | Extract<EntryTiming["start"], string>;
  end: HistoryDate | Exclude<EntryTiming["end"], GivenDate>;
}

export const isSinceDate = (date: HistoryDate): date is SinceDate => "after" in date;

/** Exact at any scale: the Big Bang is a whole day, so a millionth of a second after it keeps its place. */
export function sinceExtent({ after: [earliest, latest] }: SinceDate): Extent {
  const from = add(BIG_BANG, earliest);
  const to = add(BIG_BANG, latest);
  return { from, to, softFrom: from, softTo: to };
}
