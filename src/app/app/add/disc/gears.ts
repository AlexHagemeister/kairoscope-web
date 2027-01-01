// How far each ring turns: core/when/disc says which mark a time stands at, and here a mark gets its
// width. Every ring shows the one time, so all of them follow from it.

import { civilFromDays } from "@/core/time";
import { markAt, placeAt, RINGS, spanOf, stops, timeAt, type Disc, type DiscTime, type Grain } from "@/core/when";

/** The marks that a ring is measured in, from the rim inward. Seasons are three months, and a part of the day some hours. */
export const UNITS = ["far", "year", "month", "day", "hour"] as const satisfies readonly Grain[];
export const ringOf = (grain: Grain) => ({ far: 0, year: 1, season: 2, month: 2, day: 3, part: 4, hour: 4, minute: 4 })[grain];
const PX = [0, 58, 52, 40, 26];
/** A year before the year 1 has a second figure and "million" to show. */
const DEEP_PX = 50;

export interface Gears {
  /** Where a ring stands at a time, in px along its rim. */
  place(ring: number, at: DiscTime): number;
  time(ring: number, px: number): DiscTime;
  /** Where a mark begins and ends. */
  edges(grain: Exclude<Grain, "minute">, i: number): readonly [number, number];
  /** Where the present is on each ring. */
  readonly now: readonly number[];
  /** The last mark that is engraved up to a place on its ring. The one that holds the present is, however little of it has been. */
  lastUpTo(grain: Exclude<Grain, "minute">, px: number): number;
}

export function gearsOf(disc: Disc): Gears {
  // Even decades, then centuries closing up, then powers of ten like a slide rule.
  const { year } = civilFromDays(disc.now.day);
  const widths = disc.far.map(({ first, last, count }) => {
    if (count !== undefined) return count >= 10e9 ? 26 : Math.max(13, 250 * Math.log10((year - first + 1) / (year - last)));
    if (last - first === 9) return first < 1900 ? 48 : 60;
    return first < 1000 ? 32 : 42 + (first - 1000) / 50;
  });
  const starts = widths.reduce<number[]>((all, width) => [...all, all.at(-1)! + width], [0]);
  const find = (px: number) => {
    let [low, high] = [0, widths.length - 1];
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (starts[middle] <= px) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const toPx = (ring: number, place: number) => {
    if (ring === 0) {
      const i = Math.min(widths.length - 1, Math.max(0, Math.floor(place)));
      return starts[i] + (place - i) * widths[i];
    }
    return ring === 1 && place < 1 ? PX[1] + (place - 1) * DEEP_PX : place * PX[ring];
  };
  const place = (ring: number, at: DiscTime) => toPx(ring, placeAt(disc, UNITS[ring], at));
  const time = (ring: number, px: number) => {
    if (ring === 0) {
      const i = find(px);
      return timeAt(disc, "far", i + (px - starts[i]) / widths[i]);
    }
    return timeAt(disc, UNITS[ring], ring === 1 && px < PX[1] ? 1 + (px - PX[1]) / DEEP_PX : px / PX[ring]);
  };
  const now = UNITS.map((unit, ring) => place(ring, stops(disc, unit, {}).to));
  // Asked of the time and not of its place, which is too close to the mark before when it has just begun.
  const latest = Object.fromEntries(RINGS.flat().map((grain) => [grain, markAt(disc, grain, stops(disc, grain, {}).to)]));
  return {
    place,
    time,
    edges(grain, i) {
      if (grain === "season") return [(i * 3 - 1) * PX[2], (i * 3 + 2) * PX[2]];
      const ring = ringOf(grain);
      if (grain !== "part") return [toPx(ring, i), toPx(ring, i + 1)];
      const { from, to } = spanOf(disc, "part", i);
      return [place(4, from), place(4, to)];
    },
    now,
    lastUpTo: (grain, px) => (px < now[ringOf(grain)] ? markAt(disc, grain, time(ringOf(grain), px)) : latest[grain]),
  };
}

export const markUnder = (disc: Disc, gears: Gears, grain: Grain, px: number) => markAt(disc, grain, gears.time(ringOf(grain), px));
