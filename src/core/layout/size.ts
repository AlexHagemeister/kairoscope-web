// How large something is at a zoom. It is there as a speck, far off, and grows from the first bit of any zoom, as what
// one flies toward does. True scale is impossible: a name would be a speck and then a wall within a few swipes. So size
// follows the zoom at a share of its rate, the same for everything, and things grow and shrink together.
//
// The zoom decides, and how far out the thing came in. So the same zoom is the same size coming and going, and nothing
// moves by itself. Of what fills the screen at a zoom, half came in within the last factor of 2. That is why few ever
// reach their largest size, and why a thing cannot take long to be large enough to read.

import type { Window } from "./lanes";
import type { Item } from "./prepare";
import { FADE_ZOOM, FIRST_RATE, INSIDE_SCREENS, LARGEST, LARGEST_SPAN, LAST_RATE, PASS_RATE, PASS_ZOOM, PHONE_PX, SMALLEST, SWELL_ZOOM, SWELLS_FROM } from "./tuning";

/** The most a thing in a lane grows to, before one goes through it. */
export const mostOf = ({ timing }: Item) => (timing.end === null ? LARGEST : LARGEST_SPAN);

/** The zooming it takes to grow to `most`, as a natural log. The rate goes evenly from the first to the last, and there it is as large as it gets. */
export const growsFor = (most: number) => (2 * Math.log(most / SMALLEST)) / (FIRST_RATE + LAST_RATE);

/** The longest that can be spread over. Slower, and it seems to stand still. */
export const slowestFor = (most: number) => Math.log(most / SMALLEST) / LAST_RATE;

/**
 * The size that lanes keep room for, of what comes in at the zoom `from`. It grows more slowly than the room between things
 * does, so what once stands apart stays apart closer in. While it swells it is smaller, and that grows faster.
 */
export function fittedAt(zoom: number, from: number, most: number, whole = growsFor(most)): number {
  if (zoom >= from) return SMALLEST;
  const gone = Math.min(whole, Math.log(from / zoom));
  // Over a longer way it grows more slowly, and more evenly, and so is never larger than on the usual one.
  const mean = Math.log(most / SMALLEST) / whole;
  const last = Math.min(LAST_RATE, mean);
  return SMALLEST * Math.exp(gone * (2 * mean - last - ((mean - last) * gone) / whole));
}

/**
 * The zoom from which one goes through a stretch of time, `length` seconds long, that comes in at `widest` and is gone at
 * `closest`: it is wider than a phone held upright by then, and swells and thins out until it is behind. One that comes in later than
 * that has come in full first. 0 for one that is not left that way.
 */
export function passesFrom({ closest, widest }: Window, length: number): number {
  const from = Math.min(closest * PASS_ZOOM, length / (INSIDE_SCREENS * PHONE_PX), widest / SWELL_ZOOM);
  return from >= closest * FADE_ZOOM ? from : 0;
}

/** What it is multiplied by while it swells out of the line, `share` of the way in. */
export const swelling = (share: number) => SWELLS_FROM + (1 - SWELLS_FROM) * share;

/** What it is multiplied by while one goes through it. */
function passing(zoom: number, passes: number): number {
  const gone = Math.log(passes / zoom);
  return Math.exp(gone * (LAST_RATE + ((PASS_RATE - LAST_RATE) * gone) / (2 * Math.log(PASS_ZOOM))));
}

/** The most anything is ever drawn at, just before one has gone through it. */
export const LARGEST_OF_ALL = LARGEST * passing(1, PASS_ZOOM);

/**
 * Its size as it is drawn. From `passes` on one goes through it, and it grows past `most`. Of a stretch of time the growing
 * is spread over all the way to `until`, where that is further than usual.
 */
export function sizeAt(zoom: number, from: number, most: number, { passes, until }: { readonly passes: number; readonly until: number }): number {
  const usual = growsFor(most);
  const size = fittedAt(Math.max(zoom, passes), from, most, until > 0 ? Math.max(usual, Math.min(slowestFor(most), Math.log(from / until))) : usual)
    * swelling(Math.min(1, Math.max(0, Math.log(from / zoom) / Math.log(SWELL_ZOOM))));
  return zoom < passes ? size * passing(zoom, passes) : size;
}
