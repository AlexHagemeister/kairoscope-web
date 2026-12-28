// When an entry happened: its start, its end, and the rules a new one must pass.

import { unclippedExtent } from "./extent";
import { hasClock, parseGivenDate, readObject, type DateProblem, type GivenDate, type Parsed, type PartialDate } from "./given-date";
import { add, compare, type Moment } from "./moment";
import type { LineTiming } from "./since-date";
import type { Zones } from "./zone";

/** With a null end it is an event. With anything else it is a span. There is no type to store. */
export interface EntryTiming {
  start: GivenDate | "unknown";
  end: null | "ongoing" | "unknown" | GivenDate;
}

export const isSpan = (timing: EntryTiming) => timing.end !== null;

/** Whether one of its ends says where it goes on the line. "Ongoing" does: it runs to now. */
export const hasPlace = ({ start, end }: LineTiming) => start !== "unknown" || (end !== null && end !== "unknown");

export type TimingProblem =
  | "shape"
  | "unknown-field"
  | "no-known-end" // nothing says where it goes on the line
  | { end: "start" | "end"; problem: DateProblem };

/** Reads a stored or submitted timing. It checks the form only, so a stored entry always reads back. */
export function parseTiming(input: unknown): Parsed<EntryTiming, TimingProblem> {
  const raw = readObject(input, ["start", "end"]);
  if (typeof raw === "string") return { ok: false, problem: raw };
  if (raw.start === undefined || raw.end === undefined) return { ok: false, problem: "shape" };

  let start: EntryTiming["start"] = "unknown";
  if (raw.start !== "unknown") {
    const parsed = parseGivenDate(raw.start);
    if (!parsed.ok) return { ok: false, problem: { end: "start", problem: parsed.problem } };
    start = parsed.value;
  }
  let end: EntryTiming["end"];
  if (raw.end === null || raw.end === "ongoing" || raw.end === "unknown") {
    end = raw.end;
  } else {
    const parsed = parseGivenDate(raw.end);
    if (!parsed.ok) return { ok: false, problem: { end: "end", problem: parsed.problem } };
    end = parsed.value;
  }
  if (!hasPlace({ start, end })) return { ok: false, problem: "no-known-end" };
  return { ok: true, value: { start, end } };
}

/**
 * The server does not know the viewer's zone, and somewhere it is already 14 hours later than UTC.
 * It checks with this slack. The phone, which knows its zone, uses none.
 */
export const SERVER_SLACK_SECONDS = 14 * 3600;

export type NewEntryProblem = "start-in-future" | "end-in-future" | "ends-before-start";

/**
 * Why a new or edited entry should be refused, or null. Run it only when a person saves, never
 * when reading a stored entry: a phone clock that ran fast must not make an entry unreadable.
 * "Around" counts in the person's favor in every check.
 */
export function checkNewEntry(
  { start, end }: EntryTiming,
  zones: Zones,
  now: Moment,
  slackSeconds = 0,
): NewEntryProblem | null {
  const horizon = add(now, slackSeconds);
  const s = start === "unknown" ? null : unclippedExtent(start, zones);
  const e = end === null || end === "unknown" || end === "ongoing" ? null : unclippedExtent(end, zones);
  if (s && compare(s.softFrom, horizon) > 0) return "start-in-future";
  if (e && compare(e.softFrom, horizon) > 0) return "end-in-future";
  if (s && e && start !== "unknown" && typeof end === "object" && end !== null) {
    // Two dates that both float move together, so the viewer's zone cannot reorder them.
    const slack = floats(start.from, zones) === floats(end.to ?? end.from, zones) ? 0 : slackSeconds;
    const reach = add(e.softTo, slack);
    // `softTo` is the first instant after the end. The second test spares a day that a zone
    // skipped, which has no length at all.
    if (compare(s.softFrom, reach) >= 0 && compare(s.softFrom, e.softFrom) > 0) return "ends-before-start";
  }
  return null;
}

/** Whether a date reads in the viewer's zone, which includes a named zone this device does not know. */
const floats = (date: PartialDate, zones: Zones) =>
  !hasClock(date) || (date.offsetMin === undefined && (date.tz === undefined || !zones.named(date.tz)));
