// A date the way a person gave it. This is what gets stored, as JSON, and nothing here fills in
// what they left out (VISION invariant 4).

import { civilFromDays, daysFromCivil, daysInMonth, type LocalTime } from "./civil";
import { compare, moment, wholeMs, type Moment } from "./moment";
import { toLocal, type Zone } from "./zone";

/** A date down to the finest field given. A field that was not given is absent. */
export interface PartialDate {
  /** Astronomical: 0 is 1 BC, -1 is 2 BC. */
  year: number;
  month?: number;
  day?: number;
  hour?: number;
  minute?: number;
  second?: number;
  ms?: number;
  /** IANA zone name. Only with a clock time. */
  tz?: string;
  /** Minutes east of UTC. Only with a clock time, and it wins over `tz`. */
  offsetMin?: number;
}

export interface GivenDate {
  v: 1;
  from: PartialDate;
  /** The other end of a range, inclusive: 1990 to 1999 is "the 90s". */
  to?: PartialDate;
  /** "Around". */
  about: boolean;
  /** The person's own words, shown as they are. */
  said?: string;
}

/** From coarse to fine. Each needs the one before it. */
export const FIELDS = ["year", "month", "day", "hour", "minute", "second", "ms"] as const;
export type Precision = (typeof FIELDS)[number];

/** How exact a date is: its finest field. */
export function precisionOf(date: PartialDate): Precision {
  let finest: Precision = "year";
  for (const field of FIELDS) if (date[field] !== undefined) finest = field;
  return finest;
}

export const hasClock = (date: PartialDate) => date.hour !== undefined;

const CLOCK_UNIT_MS: Partial<Record<Precision, number>> = { hour: 3_600_000, minute: 60_000, second: 1000, ms: 1 };

/** How long a date with a clock time lasts, in seconds: 3 PM is an hour, 3:05 PM a minute. */
export function clockUnitSeconds(date: PartialDate): number {
  return (CLOCK_UNIT_MS[precisionOf(date)] ?? 0) / 1000;
}

/** The stretch a date covers on the wall calendar. The end is the first instant after it. */
export function localBounds(date: PartialDate): { start: LocalTime; end: LocalTime } {
  const { year, month, day, hour, minute = 0, second = 0, ms = 0 } = date;
  const first = daysFromCivil(year, month ?? 1, day ?? 1);
  if (hour !== undefined) {
    const startMs = ((hour * 60 + minute) * 60 + second) * 1000 + ms;
    const endMs = startMs + clockUnitSeconds(date) * 1000;
    return { start: moment(first, startMs / 1000), end: moment(first, endMs / 1000) };
  }
  const after =
    day !== undefined ? first + 1
    : month !== undefined ? first + daysInMonth(year, month)
    : daysFromCivil(year + 1, 1, 1);
  return { start: moment(first, 0), end: moment(after, 0) };
}

/**
 * Writes an instant down as a date of the given precision, the way an entry added "now" is stored.
 * With a clock time it keeps the offset, and the zone's name when the caller knows it.
 */
export function givenAt(at: Moment, precision: Precision, zone: Zone, tz?: string): GivenDate {
  const local = toLocal(at, zone);
  const totalMs = wholeMs(local.sec);
  const all = {
    ...civilFromDays(local.day),
    hour: Math.floor(totalMs / 3_600_000),
    minute: Math.floor(totalMs / 60_000) % 60,
    second: Math.floor(totalMs / 1000) % 60,
    ms: totalMs % 1000,
  };
  const from: PartialDate = { year: all.year };
  for (const field of FIELDS.slice(0, FIELDS.indexOf(precision) + 1)) from[field] = all[field];
  if (hasClock(from)) {
    if (tz !== undefined) from.tz = tz;
    // Zones before standard time are odd seconds off UTC, which whole minutes cannot say.
    const offsetMin = zone.offsetAt(at) / 60;
    if (Number.isInteger(offsetMin)) from.offsetMin = offsetMin + 0;
  }
  return { v: 1, from, about: false };
}

// --- the validator, for the client and the server alike ---

export const MAX_SAID_LENGTH = 200;
/** Room for the Big Bang and its uncertainty. */
export const MAX_YEAR = 14_000_000_000;
const MAX_TZ_LENGTH = 64;
const MAX_OFFSET_MIN = 18 * 60;
/** The widest two places' clocks can differ. */
const WIDEST_CLOCK_GAP_SECONDS = 26 * 3600;

export type DateProblem =
  | "shape" // not the right kind of value, or a missing field
  | "unknown-field"
  | "gap" // a day with no month, a minute with no hour
  | "not-a-date" // February 30, 25 o'clock, a year past the Big Bang
  | "zone" // a malformed zone, or a zone with no clock time
  | "said" // nothing visible, too long, or text a database cannot hold
  | "backwards"; // the range ends before it starts

export type Parsed<T, P> = { ok: true; value: T } | { ok: false; problem: P };

class Refused extends Error {
  constructor(readonly problem: DateProblem) {
    super(problem);
  }
}

/** Checks the keys and drops undefined ones, so what comes back is what JSON would hold. */
export function readObject(input: unknown, allowed: readonly string[]): Record<string, unknown> | "shape" | "unknown-field" {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return "shape";
  const entries = Object.entries(input).filter(([, value]) => value !== undefined);
  if (entries.some(([key]) => !allowed.includes(key))) return "unknown-field";
  return Object.fromEntries(entries);
}

function fieldsOf(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  const fields = readObject(input, allowed);
  if (typeof fields === "string") throw new Refused(fields);
  return fields;
}

const LIMITS: Record<Exclude<Precision, "day">, [number, number]> = {
  year: [-MAX_YEAR, MAX_YEAR],
  month: [1, 12],
  hour: [0, 23],
  minute: [0, 59],
  second: [0, 59],
  ms: [0, 999],
};

function parsePartial(input: unknown): PartialDate {
  const raw = fieldsOf(input, [...FIELDS, "tz", "offsetMin"]);
  if (raw.year === undefined) throw new Refused("shape");
  const date: PartialDate = { year: 0 };
  let ended = false;
  for (const field of FIELDS) {
    const value = raw[field];
    if (value === undefined) {
      ended = true;
      continue;
    }
    if (ended) throw new Refused("gap");
    if (typeof value !== "number") throw new Refused("shape");
    const [min, max] = field === "day" ? [1, daysInMonth(date.year, date.month ?? 1)] : LIMITS[field];
    if (!Number.isInteger(value) || value < min || value > max) throw new Refused("not-a-date");
    date[field] = value + 0;
  }
  if (raw.tz !== undefined) {
    // The shape only. Whether a name is known depends on the device, and a phone may know a zone
    // the server does not. An unknown one reads in the viewer's zone.
    const { tz } = raw;
    if (typeof tz !== "string" || tz.length > MAX_TZ_LENGTH || !/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(tz)) {
      throw new Refused("zone");
    }
    date.tz = tz;
  }
  if (raw.offsetMin !== undefined) {
    const { offsetMin } = raw;
    if (typeof offsetMin !== "number" || !Number.isInteger(offsetMin) || Math.abs(offsetMin) > MAX_OFFSET_MIN) {
      throw new Refused("zone");
    }
    date.offsetMin = offsetMin + 0;
  }
  if (!hasClock(date) && (date.tz !== undefined || date.offsetMin !== undefined)) throw new Refused("zone");
  return date;
}

/** Whether a range runs forward. "June 2009 to 2009" does: the end may be coarser than the start. */
function runsForward(from: PartialDate, to: PartialDate): boolean {
  let { start } = localBounds(from);
  let { end } = localBounds(to);
  let slack = 0;
  if (from.offsetMin !== undefined && to.offsetMin !== undefined) {
    start = moment(start.day, start.sec - from.offsetMin * 60);
    end = moment(end.day, end.sec - to.offsetMin * 60);
  } else if (from.tz !== to.tz || from.offsetMin !== to.offsetMin) {
    // Two places, and this pure check does not know how far apart their clocks are. A flight can
    // land before it left by the wall clock, so refuse only what no pair of zones explains.
    slack = WIDEST_CLOCK_GAP_SECONDS;
  }
  return compare(start, moment(end.day, end.sec + slack)) < 0;
}

/** Has something to see, and nothing Postgres refuses in JSON: a null character or half an emoji. */
const isStorableText = (text: string) =>
  /[\p{L}\p{N}\p{P}\p{S}]/u.test(text) && !text.includes("\0") && text.isWellFormed();

/** Reads a stored or submitted date. Returns a clean copy, or why it was refused. */
export function parseGivenDate(input: unknown): Parsed<GivenDate, DateProblem> {
  try {
    const raw = fieldsOf(input, ["v", "from", "to", "about", "said"]);
    if (raw.v !== 1 || typeof raw.about !== "boolean") throw new Refused("shape");
    const value: GivenDate = { v: 1, from: parsePartial(raw.from), about: raw.about };
    if (raw.to !== undefined) {
      value.to = parsePartial(raw.to);
      if (!runsForward(value.from, value.to)) throw new Refused("backwards");
    }
    if (raw.said !== undefined) {
      if (typeof raw.said !== "string") throw new Refused("shape");
      if (!isStorableText(raw.said) || raw.said.length > MAX_SAID_LENGTH) throw new Refused("said");
      value.said = raw.said;
    }
    return { ok: true, value };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, problem: error.problem };
    throw error;
  }
}
