// How large something is at a zoom. It swells out of the line, grows as one goes closer, and is largest once it
// is as wide on the screen as things of its kind get. True scale is impossible: a name would be a speck and then
// a wall within a few swipes. So once it has come in, size rises gently, by nearly equal steps for equal zooming.
//
// Only the zoom decides, so the same zoom is the same size coming and going, and nothing moves by itself.

import type { Item } from "./prepare";
import { EVENT_LEAVES_SCREENS, FADE_ZOOM, HISTORY_LEAVES_SCREENS, OVER_YIELDS_SCREENS, PHONE_PX, SPAN_YIELDS_SCREENS, type Growth } from "./tuning";

/** What of a thing itself decides its size. Zooms are in seconds a px, so the largest is the furthest out. */
export interface Stature {
  /** The zoom at which it is as wide as things of its kind get, and as large. Past that it leaves, or stays as it is. */
  readonly grown: number;
  /** The zoom at which it is as wide as a phone. Closer in, its name is held at the edge of the screen. */
  readonly wide: number;
  readonly isOwnSpan: boolean;
}

/** Of a moment that stands at one place, and is at its largest from the zoom `grown`. */
export const ofMoment = (grown: number): Stature => ({ grown, wide: 0, isOwnSpan: false });

export function statureOf({ kind, timing }: Item, length: number): Stature {
  const isOwnSpan = kind === "own" && timing.end !== null;
  const screens = kind === "history" ? HISTORY_LEAVES_SCREENS : !isOwnSpan ? EVENT_LEAVES_SCREENS : timing.end === "ongoing" ? SPAN_YIELDS_SCREENS : OVER_YIELDS_SCREENS;
  return { grown: length / (screens * PHONE_PX), wide: length / PHONE_PX, isOwnSpan };
}

/** Where something shows. */
export interface Showing {
  /** Where it comes in. */
  readonly from: number;
  /** Where it is gone, one having passed through it. 0 when it stays. */
  readonly gone: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** As if it stayed however close one goes. */
function staying(zoom: number, from: number, { grown, isOwnSpan }: Stature, { smallest, largest, largestSpan, early, least, most }: Growth): number {
  if (zoom >= from) return smallest;
  const share = Math.min(1, Math.log(from / zoom) / clamp(Math.log(from / grown), least, most));
  return smallest + ((isOwnSpan ? largestSpan : largest) - smallest) * share * (1 + early * (1 - share));
}

/**
 * The size that lanes keep room for, and it is never larger than this. It grows more slowly than the room between
 * things does, so what once stands apart stays apart closer in. While it swells it is smaller, and that grows faster.
 */
export function fittedAt(zoom: number, { from, gone }: Showing, stature: Stature, growth: Growth): number {
  const size = staying(zoom, from, stature, growth);
  // A name held at the edge is not passed by, and would only be a text that changes size.
  if (zoom >= gone * FADE_ZOOM || gone < stature.wide) return size;
  return size * growth.passing ** Math.min(1, Math.log((gone * FADE_ZOOM) / zoom) / Math.log(FADE_ZOOM));
}

/** What it is multiplied by while it swells out of the line, `share` of the way in. */
export const swelling = (share: number, { swells }: Growth) => swells + (1 - swells) * share;

export const sizeAt = (zoom: number, showing: Showing, stature: Stature, growth: Growth): number =>
  fittedAt(zoom, showing, stature, growth) * swelling(clamp(Math.log(showing.from / zoom) / Math.log(FADE_ZOOM), 0, 1), growth);

export const largestOf = ({ largest, passing }: Growth) => largest * passing;
