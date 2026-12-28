// Where a given date falls on the line: always a stretch, never a point standing in for one.
// Extents are worked out when needed and never stored.

import { add, earliest, latest, type Moment } from "./moment";
import { clockUnitSeconds, hasClock, localBounds, precisionOf, type PartialDate, type Precision } from "./given-date";
import { BIG_BANG } from "./since";
import { isSinceDate, sinceExtent, type HistoryDate } from "./since-date";
import { fixedZone, toMoment, type Zone, type Zones } from "./zone";

export interface Stretch {
  readonly from: Moment;
  /** The first instant after it. */
  readonly to: Moment;
}

export interface Extent extends Stretch {
  /** How far "around" reaches before `from` and past `to`. Equal to them when the date is not "around". */
  readonly softFrom: Moment;
  readonly softTo: Moment;
}

const HOUR = 3600;
const DAY = 24 * HOUR;

/** How far "around" reaches on each side, in seconds, by how exact the date is. Tune it here. */
export const AROUND_SECONDS: Record<Precision, number> = {
  year: 365.2425 * DAY,
  month: 15 * DAY,
  day: 2 * DAY,
  hour: HOUR,
  minute: 10 * 60,
  second: 10,
  ms: 0,
};

/** A date with no clock time is that date wherever you are. A clock time belongs to its own zone. */
function zoneOf(date: PartialDate, zones: Zones): Zone {
  if (!hasClock(date)) return zones.viewer;
  if (date.offsetMin !== undefined) return fixedZone(date.offsetMin * 60);
  return (date.tz !== undefined ? zones.named(date.tz) : undefined) ?? zones.viewer;
}

function stretchOf(date: PartialDate, zones: Zones): Stretch {
  const zone = zoneOf(date, zones);
  const { start, end } = localBounds(date);
  const from = toMoment(start, zone);
  // A minute lasts a minute even when the clock changes at the end of it.
  return { from, to: hasClock(date) ? add(from, clockUnitSeconds(date)) : toMoment(end, zone) };
}

/** The extent before it is clipped to the time there has been. For checks on a new entry, not for drawing. */
export function unclippedExtent(given: HistoryDate, zones: Zones): Extent {
  if (isSinceDate(given)) return sinceExtent(given);
  const first = stretchOf(given.from, zones);
  const last = given.to ? stretchOf(given.to, zones) : first;
  const from = first.from;
  const to = latest(from, last.to);
  if (!given.about) return { from, to, softFrom: from, softTo: to };
  return {
    from,
    to,
    softFrom: add(from, -AROUND_SECONDS[precisionOf(given.from)]),
    softTo: add(to, AROUND_SECONDS[precisionOf(given.to ?? given.from)]),
  };
}

const within = ({ from, to, softFrom, softTo }: Extent, bound: (at: Moment) => Moment): Extent =>
  ({ from: bound(from), to: bound(to), softFrom: bound(softFrom), softTo: bound(softTo) });

/** The extent cut to where the line starts. There is no time before it to be looked at. */
export const sinceTheBeginning = (extent: Extent) => within(extent, (at) => latest(BIG_BANG, at));

/** Where a date falls, never past `now`: "today" ends at the dot (VISION invariant 2). Nor is it before the Big Bang. */
export function extent(given: HistoryDate, zones: Zones, now: Moment): Extent {
  return within(sinceTheBeginning(unclippedExtent(given, zones)), (at) => earliest(at, now));
}

/** The outer reach of a stretch of time, from its start to its end, "around" included. An end nobody knows adds nothing. */
export function spanReach(start: HistoryDate | "unknown", end: HistoryDate | "unknown" | "ongoing", zones: Zones, now: Moment): Stretch {
  const s = start === "unknown" ? null : extent(start, zones, now);
  const e = end === "unknown" ? null : end === "ongoing" ? { softFrom: now, softTo: now } : extent(end, zones, now);
  const first = s ?? e;
  const last = e ?? s;
  if (!first || !last) throw new Error("A span needs at least one known end");
  // Two "around" ends may overlap the wrong way round, so take the outermost of each.
  return { from: earliest(first.softFrom, last.softFrom), to: latest(first.softTo, last.softTo) };
}
