// The dates the disc can say, from a decade down to a minute, each with the words it is written in.

import { formatGiven, yearAlone, type GivenDate } from "../time";
import { clock, dayOf, inYears, partOf, plain, seasonOf, type Part, type Season, type WhenContext } from "./build";

export function decade(year: number): GivenDate {
  const first = Math.floor(year / 10) * 10;
  // "The 1800s" are the hundred years, but "the 2000s" are the ten.
  return inYears(first, 10, first % 100 === 0 && first !== 2000 ? `between ${first} and ${first + 9}` : `the ${first}s`);
}
export const seasonIn = (year: number, season: Season) => seasonOf(season, year, `${season} ${yearAlone(year)}`);
export const dayAt = (days: number) => plain(dayOf(days));
/** "The evening of June 14, 2009". */
export const partIn = (days: number, part: Part, context: WhenContext) =>
  partOf(days, part, `the ${part} of ${formatGiven(dayAt(days), context.locale)}`, context);
export const timeOn = (days: number, hour: number, minute: number | undefined, context: WhenContext) => plain(clock(days, hour, minute, context));

/** Whether "around" would add anything to it: a date that is one calendar unit, and not a stretch. */
export const canBeAround = ({ to, said, from }: GivenDate) => to === undefined && said === undefined && from.minute === undefined;
