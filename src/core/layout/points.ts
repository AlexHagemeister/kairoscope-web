// What of a person's own is a point on the line itself: each moment and each photo, at its own time. One nobody knows the
// time of that closely is a soft stretch. And how much room their spans take over the line, which history stands on.

import { compare, diffSeconds, type Moment, type View } from "../time";
import type { Range } from "./groups";
import type { Window } from "./lanes";
import { strengthAt, type PlacedPicture } from "./pictures";
import { countsFor, type Entry } from "./prepare";
import { EVENT_LEAVES_SCREENS, FADE_ZOOM, LANE_PX, LOOSE_SECONDS, MIN_SHAPE_PX, OPEN_PX, OVER_YIELDS_SCREENS, PASSED_SCREENS, PHONE_PX, PICTURE_LEAVES_SCREENS, RISE_ZOOM, SPAN_YIELDS_SCREENS, SPECK_PX } from "./tuning";

export interface Point {
  readonly entryId: string;
  /** Its index in `Pictures.placed`, or null for a moment without photos. */
  readonly picture: number | null;
  /** A moment's, and not one more of its photos, or one by itself. */
  readonly isMoment: boolean;
  readonly anchor: Moment;
  readonly first: Moment;
  readonly last: Moment;
  /** Shows only at zooms past this. */
  readonly closest: number;
}

/** How near one can go to a moment before it leaves. */
const leavesAt = ({ length }: Entry) => length / ((length > LOOSE_SECONDS ? EVENT_LEAVES_SCREENS : PASSED_SCREENS) * PHONE_PX);

/** In time order, as `own` and `placed` are. A moment and its first photo are one point. */
export function pointsOf(own: readonly Entry[], placed: readonly PlacedPicture[]): Point[] {
  const entries = new Map(own.map((entry) => [entry.item.id, entry]));
  const firsts = new Map<string, number>();
  placed.forEach(({ picture: { entryId, place }, moment }, i) => {
    if (moment && !(placed[firsts.get(entryId) ?? -1]?.picture.place <= place)) firsts.set(entryId, i);
  });
  const points = placed.map(({ picture: { entryId }, anchor, first, last, closest, moment }, i): Point => {
    const isFirst = firsts.get(entryId) === i;
    return { entryId, picture: i, isMoment: isFirst && moment?.text !== "", anchor, first, last, closest: isFirst ? Math.min(closest, leavesAt(entries.get(entryId)!)) : closest };
  });
  for (const entry of own) {
    const { item: { id, timing }, anchor, from, to } = entry;
    if (timing.end === null && !firsts.has(id)) points.push({ entryId: id, picture: null, isMoment: true, anchor, first: from, last: to, closest: leavesAt(entry) });
  }
  return points.sort((a, b) => compare(a.anchor, b.anchor));
}

/** The zooms at which each lane of spans, or one further out, is in use, as one window, so that what stands on them rises once and sinks once. From `gathers` on out there are none. */
export function heldBy(own: readonly Entry[], lanes: number, gathers: number): (Window | null)[] {
  const held: (Window | null)[] = Array.from({ length: lanes }, () => null);
  const hold = (lane: number, { closest, widest }: Window) => {
    if (closest >= widest) return;
    for (let k = 0; k <= lane; k++) held[k] = { closest: Math.min(closest, held[k]?.closest ?? Infinity), widest: Math.max(widest, held[k]?.widest ?? 0) };
  };
  for (const entry of own) {
    const { item: { timing: { end } }, place } = entry;
    if (end === null) continue;
    if (place) hold(place.lane, place.shape);
    // Where it is counted in `more`, which is level with the last lane.
    const counted = { closest: countsFor(entry) / ((end === "ongoing" ? SPAN_YIELDS_SCREENS : OVER_YIELDS_SCREENS) * FADE_ZOOM * PHONE_PX), widest: gathers };
    hold(lanes - 1, place ? { closest: counted.closest, widest: Math.min(counted.widest, place.shape.closest * FADE_ZOOM) } : counted);
    if (place) hold(lanes - 1, { closest: Math.max(counted.closest, place.shape.widest / FADE_ZOOM), widest: counted.widest });
  }
  return held;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Px that a person's spans push history up at a zoom. All of it before one of them comes, and until it has gone. */
export const riseAt = (held: readonly (Window | null)[], zoom: number) => LANE_PX * held.reduce((sum, window) => {
  if (!window) return sum;
  const outside = Math.log(Math.max(zoom / window.widest, window.closest / zoom, 1));
  return sum + smooth(clamp(1 - outside / Math.log(RISE_ZOOM)));
}, 0);

export interface Speck {
  readonly x: number;
  /** For one from sometime in a stretch of so many px, with `x` in its middle. 0 for a speck. */
  readonly width: number;
  /** About how many lie within SPECK_PX of it: the more, the larger. */
  readonly crowd: number;
  /** How closely others stand around it, from 0 for none near: the more, the smaller, so that a full year is a thin strand and no bar. */
  readonly dense: number;
  /** 1 for a moment, 0 for a photo by itself, which is quieter. */
  readonly moment: number;
  readonly opacity: number;
  /** Of `Prepared.points`. */
  readonly range: Range;
}

/** Points this near to each other are drawn once. Nobody sees which of them moved. */
const SAME_PX = 0.25;
const FAINT = 0.004;
/** Others this near make one smaller. */
const DENSE_PX = 12;

/**
 * Those on the screen, from left to right, and stretches before specks. By the times alone and the zoom, so that travel only
 * moves them, and each grows with the ones around it bit by bit. A stretch comes from a speck as it opens.
 */
export function specksAt(points: readonly Point[], { center, secPerPx: zoom, width }: View, now: Moment): Speck[] {
  const xOf = (at: Moment) => width / 2 + diffSeconds(at, center) / zoom;
  const dotX = xOf(now);
  /** The first that stands at `x` or right of it. */
  const from = (x: number) => {
    let [low, high] = [0, points.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (xOf(points[middle].anchor) < x) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  // The widest there is reaches this far from where it stands, which can be at one end of it.
  const reach = Math.max(PICTURE_LEAVES_SCREENS, PASSED_SCREENS) * PHONE_PX;
  const stretches: Speck[] = [];
  const specks: { x: number; weight: number; opacity: number; moment: number; range: [number, number]; key: number }[] = [];
  const near = 2 * DENSE_PX;
  for (let i = from(-reach), stop = from(width + reach); i < stop; i++) {
    const { anchor, first, last: end, isMoment } = points[i];
    const strength = strengthAt(zoom, points[i]);
    if (strength < FAINT) continue;
    const x = Math.min(dotX, xOf(anchor));
    const right = Math.min(dotX, xOf(end));
    const wide = right - xOf(first);
    const open = clamp((wide - MIN_SHAPE_PX) / (OPEN_PX - MIN_SHAPE_PX));
    if (open > 0) {
      // Several with no more to say than "2009" are one stretch.
      const middle = right - wide / 2;
      const last = stretches.at(-1);
      if (last && last.x === middle && last.width === wide) stretches[stretches.length - 1] = { ...last, crowd: last.crowd + 1, range: [last.range[0], i + 1] };
      else if (right > 0 && middle - wide / 2 < width) stretches.push({ x: middle, width: wide, crowd: 1, dense: 0, moment: Number(isMoment), opacity: strength * open, range: [i, i + 1] });
    }
    const weight = strength * (1 - open);
    if (weight < FAINT || x < -near || x > width + near) continue;
    // Cut by the clock and not by the screen, and from the latest, since seconds counted from one billions of years old are too rough.
    const key = Math.floor(diffSeconds(points[points.length - 1].anchor, anchor) / (SAME_PX * zoom));
    const last = specks.at(-1);
    if (last?.key !== key) specks.push({ x, weight, opacity: weight, moment: Number(isMoment) * weight, range: [i, i + 1], key });
    else {
      last.weight += weight;
      last.x += ((x - last.x) * weight) / last.weight;
      last.opacity = Math.max(last.opacity, weight);
      last.moment = Math.max(last.moment, Number(isMoment) * weight);
      last.range[1] = i + 1;
    }
  }
  let begin = 0;
  return [...stretches, ...specks.map(({ x, opacity, moment, range }): Speck => {
    while (x - specks[begin].x > DENSE_PX) begin++;
    let [crowd, dense] = [0, 0];
    for (let k = begin; k < specks.length && specks[k].x - x < DENSE_PX; k++) {
      const away = Math.abs(specks[k].x - x);
      crowd += specks[k].weight * Math.max(0, 1 - away / SPECK_PX);
      dense += Math.min(1, specks[k].weight) * Math.min(away / SPECK_PX, 1) * (1 - away / DENSE_PX);
    }
    return { x, width: 0, crowd, dense, moment: opacity > 0 ? moment / opacity : 0, opacity, range };
  })];
}
