// How large something is at a zoom. It comes in small, grows as one goes closer, and is largest once it
// is as wide on the screen as things of its kind get. True scale is impossible: a name would be a speck and then
// a wall within a few swipes. So size rises gently, by equal steps of zoom for nearly equal steps of size.
//
// Only the zoom decides, so the same zoom is the same size coming and going, and nothing moves by itself.
// It always grows more slowly than the room between things does, so what once stands apart stays apart closer in.

import type { Item } from "./prepare";
import { EVENT_LEAVES_SCREENS, FADE_ZOOM, HISTORY_LEAVES_SCREENS, OVER_YIELDS_SCREENS, PHONE_PX, SPAN_YIELDS_SCREENS, type Growth } from "./tuning";

/** The zooms that decide the size of one thing, in seconds a px, so the largest is the furthest out. */
export interface Growing {
  /** Where it comes in, at its smallest. */
  readonly from: number;
  /** Where it is in scale no longer, or would be if nothing took its place: it is largest there. */
  readonly grown: number;
  /** Where it is gone, one having passed through it. 0 when it stays. */
  readonly gone: number;
}

/** The zoom at which it is as wide as things of its kind get, and as large. Past that it leaves, or stays as it is. */
export function grownAt({ kind, timing }: Item, length: number): number {
  const screens = kind === "history" ? HISTORY_LEAVES_SCREENS : timing.end === null ? EVENT_LEAVES_SCREENS : timing.end === "ongoing" ? SPAN_YIELDS_SCREENS : OVER_YIELDS_SCREENS;
  return length / (screens * PHONE_PX);
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** As if it stayed however close one goes. */
function staying(zoom: number, from: number, grown: number, { smallest, largest, early, least, most }: Growth): number {
  if (zoom >= from) return smallest;
  const share = Math.min(1, Math.log(from / zoom) / clamp(Math.log(from / grown), least, most));
  return smallest + (largest - smallest) * share * (1 + early * (1 - share));
}

export function sizeAt(zoom: number, { from, grown, gone }: Growing, growth: Growth): number {
  const size = staying(zoom, from, grown, growth);
  if (zoom >= gone * FADE_ZOOM) return size;
  return size * growth.passing ** Math.min(1, Math.log((gone * FADE_ZOOM) / zoom) / Math.log(FADE_ZOOM));
}

export const largestOf = ({ largest, passing }: Growth) => largest * passing;
