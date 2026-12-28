// Where a given date falls on the line: always a stretch, never a point standing in for one.
// Extents are worked out when needed and never stored.

import { add, compare, diffSeconds, earliest, latest, type Moment } from "./moment";
import { clockUnitSeconds, hasClock, localBounds, precisionOf, type GivenDate, type PartialDate, type Precision } from "./given-date";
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

/** The extent before it is clipped to now. For checks on a new entry, not for drawing. */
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

function clip(extent: Extent, now: Moment): Extent {
  return {
    from: earliest(extent.from, now),
    to: earliest(extent.to, now),
    softFrom: earliest(extent.softFrom, now),
    softTo: earliest(extent.softTo, now),
  };
}

/** Where a date falls, never past `now`: "today" ends at the dot (VISION invariant 2). */
export function extent(given: HistoryDate, zones: Zones, now: Moment): Extent {
  return clip(unclippedExtent(given, zones), now);
}

/** For placing and sorting only. Never show it as a date. */
export function middle(stretch: Stretch): Moment {
  return add(stretch.from, diffSeconds(stretch.to, stretch.from) / 2);
}

export interface SpanExtent extends Extent {
  /**
   * The solid part, from the end of the start date to the beginning of the end date. Null when
   * the two dates touch or overlap. It does not account for "around": the soft margins do.
   */
  readonly core: Stretch | null;
  /** Nobody knows when it began: draw it fading out to the left of `from`. */
  readonly startUnknown: boolean;
  /** Nobody knows when it ended: draw it fading out to the right of `to`, no further than the dot. */
  readonly endUnknown: boolean;
  /** Still being lived: `to` is the dot. */
  readonly ongoing: boolean;
}

/**
 * Where a span falls, from its start to its end, never past `now`. An unknown end adds no length
 * of its own, so `from` and `to` then cover only the end that is known.
 */
export function spanExtent(
  start: GivenDate | "unknown",
  end: GivenDate | "unknown" | "ongoing",
  zones: Zones,
  now: Moment,
): SpanExtent {
  const dot: Extent = { from: now, to: now, softFrom: now, softTo: now };
  const s = start === "unknown" ? null : extent(start, zones, now);
  const e = end === "unknown" ? null : end === "ongoing" ? dot : extent(end, zones, now);
  const first = s ?? e;
  const last = e ?? s;
  if (!first || !last) throw new Error("A span needs at least one known end");
  return {
    // Two "around" ends may overlap the wrong way round, so take the outermost of each.
    from: earliest(first.from, last.from),
    to: latest(first.to, last.to),
    softFrom: earliest(first.softFrom, last.softFrom),
    softTo: latest(first.softTo, last.softTo),
    core: s && e && compare(s.to, e.from) < 0 ? { from: s.to, to: e.from } : null,
    startUnknown: start === "unknown",
    endUnknown: end === "unknown",
    ongoing: end === "ongoing",
  };
}
