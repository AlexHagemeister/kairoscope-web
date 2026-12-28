// How strongly an entry shows along its length. A loose date is a slope, never an edge.

import { add, compare, diffSeconds, earliest, latest, moment, sinceTheBeginning, unclippedExtent, type LineTiming, type Extent, type Moment, type Zones } from "../time";

export interface Stop {
  readonly at: Moment;
  readonly alpha: number;
}

/** An entry's shape in time, before now cuts it off. */
export interface Profile {
  /** Solid parts and slopes, in time order. */
  readonly stops: readonly Stop[];
  readonly span: boolean;
  /** Fades out past this end, by a set number of px. */
  readonly fadesBefore: boolean;
  readonly fadesAfter: boolean;
}

/** Later than anything that can be looked at: where an ongoing span ends until now cuts it. */
export const NEVER: Moment = moment(1e14, 0);

/** From this strength a shape can be seen. A name starts no earlier, or it would stand over nothing. */
export const SEEN = 0.3;

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Enough steps that a slope drawn in straight pieces looks curved. */
const STEPS = [0, 0.2, 0.4, 0.6, 0.8, 1];

const slope = (from: Moment, to: Moment, rising: boolean): Stop[] =>
  STEPS.map((t) => ({
    at: t === 1 ? to : add(from, diffSeconds(to, from) * t),
    alpha: smooth(rising ? t : 1 - t),
  }));

/** Strongest in the middle, nothing at the ends: it was somewhere in here. */
function hill(from: Moment, to: Moment): Stop[] {
  const top = add(from, diffSeconds(to, from) / 2);
  return [...slope(from, top, true), ...slope(top, to, false).slice(1)];
}

export function profileOf({ start, end }: LineTiming, zones: Zones): Profile {
  const s = start === "unknown" ? null : sinceTheBeginning(unclippedExtent(start, zones));
  if (end === null) {
    if (!s) throw new Error("An event needs a date");
    return { stops: hill(s.softFrom, s.softTo), span: false, fadesBefore: false, fadesAfter: false };
  }
  const e: Extent | null =
    end === "unknown" ? null
    : end === "ongoing" ? { from: NEVER, to: NEVER, softFrom: NEVER, softTo: NEVER }
    : sinceTheBeginning(unclippedExtent(end, zones));
  const ends = { span: true, fadesBefore: !s, fadesAfter: !e };
  if (s && e) {
    // Dates that touch or overlap leave no part that is certain.
    const stops = compare(s.to, e.from) < 0
      ? [...slope(s.softFrom, s.to, true), ...slope(e.from, e.softTo, false)]
      : hill(earliest(s.softFrom, e.softFrom), latest(s.softTo, e.softTo));
    return { stops, ...ends };
  }
  if (s) return { stops: slope(s.softFrom, s.to, true), ...ends };
  if (e) return { stops: slope(e.from, e.softTo, false), ...ends };
  throw new Error("A span needs at least one known end");
}
