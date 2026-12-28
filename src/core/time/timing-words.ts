import type { EntryTiming } from "./entry-timing";
import { unclippedExtent } from "./extent";
import { hasClock, type GivenDate } from "./given-date";
import { formatGiven } from "./labels";
import type { Zones } from "./zone";

/**
 * When something was, in words, as loosely as the person gave it. An end nobody knows is left out:
 * "from 2007" and "until 2010" claim nothing about the other side, and "since" is still going.
 *
 * With `zones`, a clock time that is not this phone's says whose it is, because the ruler beside it
 * is in the phone's own time.
 */
export function formatTiming({ start, end }: EntryTiming, locale: string, zones?: Zones): string {
  const whose = (date: EntryTiming["start"] | EntryTiming["end"]) => (zones && date && typeof date === "object" ? elsewhere(date, zones) : null);
  // Both ends in one place say it once.
  const [first, last] = [whose(start), whose(end)];
  const isOnce = first === last;
  const write = (date: GivenDate, clock: string | null) => formatGiven(date, locale) + (clock && !isOnce ? `, ${clock}` : "");
  const words = () => {
    if (start === "unknown") {
      if (end === "ongoing" || end === null || end === "unknown") return "still going";
      return `${isRange(end) ? "ended" : "until"} ${write(end, last)}`;
    }
    const from = write(start, first);
    if (end === null) return from;
    // "since 1990 to 1999" would read as a span that is over.
    if (end === "ongoing") return isRange(start) ? `began ${from}, still going` : `since ${from}`;
    if (end === "unknown") return `${isRange(start) ? "began" : "from"} ${from}`;
    const to = write(end, last);
    if (from === to) return from;
    // "1990 to 1999 to 2005" would not say which is the end.
    return isPlain(start) && isPlain(end) && isOnce ? `${from} to ${to}` : `${from}, until ${to}`;
  };
  return words() + (isOnce && first ? `, ${first}` : "");
}

/** Whose clock a time was read from, when it is not the one here: "Auckland time", or "19 hours ahead of here". */
function elsewhere(date: GivenDate, zones: Zones): string | null {
  const { tz, offsetMin } = date.from;
  if (date.said !== undefined || !hasClock(date.from)) return null;
  const { from } = unclippedExtent(date, zones);
  const theirs = offsetMin !== undefined ? offsetMin * 60 : tz === undefined ? undefined : zones.named(tz)?.offsetAt(from);
  if (theirs === undefined) return null;
  // What both clocks read at that moment, whatever they read today.
  const minutes = Math.round((theirs - zones.viewer.offsetAt(from)) / 60);
  if (minutes === 0) return null;
  const city = tz && /^(?!Etc\/)[^/]+\/(?:.+\/)?([^/]+)$/.exec(tz)?.[1];
  if (city) return `${city.replaceAll("_", " ")} time`;
  const [hours, rest] = [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60];
  const some = (count: number, unit: string) => (count === 0 ? [] : [`${count} ${unit}${count === 1 ? "" : "s"}`]);
  return `${[...some(hours, "hour"), ...some(rest, "minute")].join(" and ")} ${minutes > 0 ? "ahead of" : "behind"} here`;
}

/** Written as one date to another. */
const isRange = ({ to, said }: GivenDate) => to !== undefined && said === undefined;
const isPlain = ({ to, said }: GivenDate) => to === undefined && said === undefined;
