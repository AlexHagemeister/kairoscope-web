// How large something is at a zoom. It is there as a speck, far off, and grows from the first bit of any zoom, as what
// one flies toward does. True scale is impossible: a name would be a speck and then a wall within a few swipes. So size
// follows the zoom at a share of its rate, the same for everything, and things grow and shrink together.
//
// The zoom decides, and how far out the thing came in. So the same zoom is the same size coming and going, and nothing
// moves by itself. Of what fills the screen at a zoom, half came in within the last factor of 2. That is why few ever
// reach their largest size, and why a thing cannot take long to be large enough to read.

import type { Item } from "./prepare";
import type { Growth } from "./tuning";

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The most a thing in a lane grows to. */
export const mostOf = ({ kind, timing }: Item, { largest, largestSpan }: Growth) => (kind === "own" && timing.end !== null ? largestSpan : largest);

/** The zooming it takes to grow to `most`, as a natural log. The rate goes evenly from `first` to `last`, and there it is as large as it gets. */
export const growsFor = (most: number, { smallest, first, last }: Growth) => (2 * Math.log(most / smallest)) / (first + last);

/**
 * The size that lanes keep room for, of what comes in at the zoom `from`. It grows more slowly than the room between things
 * does, so what once stands apart stays apart closer in. While it swells it is smaller, and that grows faster.
 */
export function fittedAt(zoom: number, from: number, most: number, growth: Growth): number {
  const { smallest, first, last } = growth;
  if (zoom >= from) return smallest;
  const whole = growsFor(most, growth);
  const gone = Math.min(whole, Math.log(from / zoom));
  return smallest * Math.exp(gone * (first - ((first - last) * gone) / (2 * whole)));
}

/** What it is multiplied by while it swells out of the line, `share` of the way in. */
export const swelling = (share: number, { swells }: Growth) => swells + (1 - swells) * share;

export const sizeAt = (zoom: number, from: number, most: number, growth: Growth): number =>
  fittedAt(zoom, from, most, growth) * swelling(clamp(Math.log(from / zoom) / Math.log(growth.over), 0, 1), growth);
