import { formatGiven } from "./labels";
import { isSinceDate, type HistoryDate, type LineTiming } from "./since-date";

/**
 * When something was, in words, as loosely as the person gave it. An end nobody knows is left out:
 * "from 2007" and "until 2010" claim nothing about the other side, and "since" is still going.
 */
export function formatTiming({ start, end }: LineTiming, locale: string): string {
  if (start === "unknown") {
    if (end === "ongoing" || end === null || end === "unknown") return "still going";
    return `${isRange(end) ? "ended" : "until"} ${words(end, locale)}`;
  }
  const from = words(start, locale);
  if (end === null) return from;
  // "since 1990 to 1999" would read as a span that is over.
  if (end === "ongoing") return isRange(start) ? `began ${from}, still going` : `since ${from}`;
  if (end === "unknown") return `${isRange(start) ? "began" : "from"} ${from}`;
  const to = words(end, locale);
  if (from === to) return from;
  // "1990 to 1999 to 2005" would not say which is the end.
  return isPlain(start) && isPlain(end) ? `${from} to ${to}` : `${from}, until ${to}`;
}

const words = (date: HistoryDate, locale: string) => (isSinceDate(date) ? date.said : formatGiven(date, locale));
/** Written as one date to another. */
const isRange = (date: HistoryDate) => !isSinceDate(date) && date.to !== undefined && date.said === undefined;
const isPlain = (date: HistoryDate) => !isSinceDate(date) && date.to === undefined && date.said === undefined;
