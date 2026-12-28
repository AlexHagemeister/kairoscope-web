import type { EntryTiming } from "./entry-timing";
import type { GivenDate } from "./given-date";
import { formatGiven } from "./labels";

/**
 * When something was, in words, as loosely as the person gave it. An end nobody knows is left out:
 * "from 2007" and "until 2010" claim nothing about the other side, and "since" is still going.
 */
export function formatTiming({ start, end }: EntryTiming, locale: string): string {
  if (start === "unknown") {
    if (end === "ongoing" || end === null || end === "unknown") return "still going";
    return `${isRange(end) ? "ended" : "until"} ${formatGiven(end, locale)}`;
  }
  const from = formatGiven(start, locale);
  if (end === null) return from;
  // "since 1990 to 1999" would read as a span that is over.
  if (end === "ongoing") return isRange(start) ? `began ${from}, still going` : `since ${from}`;
  if (end === "unknown") return `${isRange(start) ? "began" : "from"} ${from}`;
  const to = formatGiven(end, locale);
  if (from === to) return from;
  // "1990 to 1999 to 2005" would not say which is the end.
  return isPlain(start) && isPlain(end) ? `${from} to ${to}` : `${from}, until ${to}`;
}

/** Written as one date to another. */
const isRange = ({ to, said }: GivenDate) => to !== undefined && said === undefined;
const isPlain = ({ to, said }: GivenDate) => to === undefined && said === undefined;
