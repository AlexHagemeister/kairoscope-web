// Time zones, as core sees them. Nothing here knows any zone's rules: the caller passes them in,
// so core stays pure. intl-zones.ts supplies them wherever JavaScript's Intl exists.

import type { LocalTime } from "./civil";
import { add, compare, moment, type Moment } from "./moment";

export interface Zone {
  /** Seconds east of UTC at an instant. May hold odd seconds: Los Angeles in 1850 is -7:52:58. */
  offsetAt(at: Moment): number;
}

export interface Zones {
  /** Where the person looking is. */
  viewer: Zone;
  /** A zone by its IANA name, or undefined when this device does not know the name. */
  named(id: string): Zone | undefined;
}

export function fixedZone(offsetSeconds: number): Zone {
  return { offsetAt: () => offsetSeconds };
}

export const UTC = fixedZone(0);

/** What the clock and calendar on the wall read at an instant. */
export function toLocal(at: Moment, zone: Zone): LocalTime {
  return add(at, zone.offsetAt(at));
}

/**
 * The instant a local time names. When clocks go back a time happens twice, and this takes the
 * first. When clocks go forward a time is skipped, and this shifts it forward by the gap, so
 * 2:30 becomes 3:30. That is also what Date and Temporal do.
 */
export function toMoment(local: LocalTime, zone: Zone): Moment {
  // Offsets stay within a day of UTC, so a day either way lands on both sides of any change.
  const before = zone.offsetAt(moment(local.day - 1, local.sec));
  const after = zone.offsetAt(moment(local.day + 1, local.sec));
  const early = add(local, -before);
  if (before === after) return early;
  const late = add(local, -after);
  const fits = [early, late].filter((at, i) => zone.offsetAt(at) === (i === 0 ? before : after));
  if (fits.length === 0) return early;
  return fits.reduce((a, b) => (compare(a, b) <= 0 ? a : b));
}
