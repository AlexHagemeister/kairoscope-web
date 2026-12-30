// How large something is at a zoom. It is there as a speck, far off, and grows from the first bit of any zoom, as what
// one flies toward does. True scale is impossible: a name would be a speck and then a wall within a few swipes. So size
// follows the zoom at a share of its rate, the same for everything, and things grow and shrink together.
//
// The zoom decides, and how far out the thing came in. So the same zoom is the same size coming and going, and nothing
// moves by itself. Of what fills the screen at a zoom, half came in within the last factor of 2. That is why few ever
// reach their largest size, and why a thing cannot take long to be large enough to read.

import type { Item } from "./prepare";
import { FIRST_RATE, LARGEST, LARGEST_SPAN, LAST_RATE, SMALLEST, SWELL_ZOOM, SWELLS_FROM } from "./tuning";

/** The most a thing in a lane grows to. */
export const mostOf = ({ timing }: Item) => (timing.end === null ? LARGEST : LARGEST_SPAN);

/** The zooming it takes to grow to `most`, as a natural log. The rate goes evenly from the first to the last, and there it is as large as it gets. */
export const growsFor = (most: number) => (2 * Math.log(most / SMALLEST)) / (FIRST_RATE + LAST_RATE);

/**
 * The size that lanes keep room for, of what comes in at the zoom `from`. It grows more slowly than the room between things
 * does, so what once stands apart stays apart closer in. While it swells it is smaller, and that grows faster.
 */
export function fittedAt(zoom: number, from: number, most: number): number {
  if (zoom >= from) return SMALLEST;
  const whole = growsFor(most);
  const gone = Math.min(whole, Math.log(from / zoom));
  return SMALLEST * Math.exp(gone * (FIRST_RATE - ((FIRST_RATE - LAST_RATE) * gone) / (2 * whole)));
}

/** What it is multiplied by while it swells out of the line, `share` of the way in. */
export const swelling = (share: number) => SWELLS_FROM + (1 - SWELLS_FROM) * share;

export const sizeAt = (zoom: number, from: number, most: number): number =>
  fittedAt(zoom, from, most) * swelling(Math.min(1, Math.max(0, Math.log(from / zoom) / Math.log(SWELL_ZOOM))));
