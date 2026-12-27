// The zone rules JavaScript already carries, through Date and Intl. Both the browser and the
// server use this. It is the only file here that depends on the machine it runs on, and a native
// app swaps it for its own.

import { daysFromCivil } from "./civil";
import { DAY_SECONDS, toUnixMsClamped } from "./moment";
import type { Zone, Zones } from "./zone";

// No zone's rules begin before 1800. Holding that value for everything earlier gives the same
// answer and keeps old calendars out of it.
const FIRST_MS = Date.UTC(1800, 0, 1);

/** Whole seconds, since a zone never changes its offset inside one. */
const wholeSecondMs = (ms: number) => Math.floor(ms / 1000) * 1000;

/** The offset comes from the local date parts, because getTimezoneOffset drops seconds. */
function offsetFromParts(ms: number, y: number, mo: number, d: number, h: number, mi: number, s: number) {
  return daysFromCivil(y, mo, d) * DAY_SECONDS + h * 3600 + mi * 60 + s - ms / 1000;
}

/** The zone this device is set to, now, even if it changes while the app is open. */
export const deviceZone: Zone = {
  offsetAt(at) {
    const ms = wholeSecondMs(Math.max(FIRST_MS, toUnixMsClamped(at)));
    const d = new Date(ms);
    return offsetFromParts(
      ms, d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(),
    );
  },
};

const known = new Map<string, Zone | undefined>();
/** More than the names there are. Names come from stored entries, so the server must not grow with them. */
const MOST_KNOWN = 1000;

/** A zone by its IANA name, or undefined when this device does not know it. */
export function namedZone(id: string): Zone | undefined {
  if (!known.has(id)) {
    if (known.size >= MOST_KNOWN) known.clear();
    known.set(id, makeZone(id));
  }
  return known.get(id);
}

function makeZone(id: string): Zone | undefined {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: id, calendar: "gregory", numberingSystem: "latn", hourCycle: "h23",
      year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
    });
  } catch {
    return undefined;
  }
  return {
    offsetAt(at) {
      const ms = wholeSecondMs(Math.max(FIRST_MS, toUnixMsClamped(at)));
      const part: Record<string, number> = {};
      for (const { type, value } of format.formatToParts(ms)) part[type] = Number(value);
      return offsetFromParts(ms, part.year, part.month, part.day, part.hour, part.minute, part.second);
    },
  };
}

export const intlZones: Zones = { viewer: deviceZone, named: namedZone };
