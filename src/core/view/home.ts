// The return to the present, in whichever way fits: the glide Alex tuned, a journey from very far, or
// no motion at all. It says where to look next, and keeps no clock of its own.

import { type Moment } from "../time";
import { glideHome, HOME, isHome, pxFromNow, viewOf, type Gaze } from "./index";
import { journeyAt, type Journey } from "./journey";

/** From further than this the glide home would take more than 1.6 seconds, most of it a blur. */
const FAR_PX = 100_000;
/** Without motion, the line fades out where it was and in at the present, in this long. */
const DISSOLVE_MS = 700;

export type Return =
  | { readonly by: "glide" }
  | { readonly by: "journey"; readonly journey: Journey; readonly ms: number }
  | { readonly by: "dissolve"; readonly ms: number };

const isFar = (gaze: Gaze) => Math.abs(pxFromNow(gaze)) > FAR_PX;

/** Where a return ends. From afar never closer than the line opens at, so one arrives at a clock. */
const homeFrom = (gaze: Gaze): Gaze =>
  ({ offset: HOME.offset, secPerPx: isFar(gaze) ? Math.max(gaze.secPerPx, HOME.secPerPx) : gaze.secPerPx });

/** Null when there is nowhere to go. `calm` when the phone asks for less motion. */
export function startReturn(gaze: Gaze, now: Moment, calm: boolean): Return | null {
  if (isHome(gaze)) return null;
  // Within a pixel of it there is nothing to see move, and nothing to hide.
  if (calm && Math.abs(pxFromNow(gaze)) >= 1) return { by: "dissolve", ms: 0 };
  if (!isFar(gaze)) return { by: "glide" };
  const from = viewOf(gaze, now, 0).center;
  return { by: "journey", journey: { from, fromZoom: gaze.secPerPx, toZoom: homeFrom(gaze).secPerPx }, ms: 0 };
}

/** One frame of it. `next` is null once it has arrived. */
export function stepReturn(way: Return, gaze: Gaze, elapsedMs: number, now: Moment): { gaze: Gaze; next: Return | null } {
  if (way.by === "glide") {
    const to = glideHome(gaze, elapsedMs);
    return { gaze: to, next: isHome(to) ? null : way };
  }
  const next = { ...way, ms: way.ms + elapsedMs };
  if (next.by === "journey") {
    const to = journeyAt(next.journey, next.ms, now);
    return to ? { gaze: to, next } : { gaze: { ...HOME, secPerPx: next.journey.toZoom }, next: null };
  }
  const passesMiddle = way.ms < DISSOLVE_MS / 2 && next.ms >= DISSOLVE_MS / 2;
  return { gaze: passesMiddle ? homeFrom(gaze) : gaze, next: next.ms >= DISSOLVE_MS ? null : next };
}

/** Where it will end, asked at any moment of the way. */
export function endOf(way: Return, gaze: Gaze): Gaze {
  return way.by === "journey" ? { ...HOME, secPerPx: way.journey.toZoom } : homeFrom(gaze);
}

/** How much of the line shows on the way, 0 to 1. */
export function strengthOf(way: Return | null): number {
  if (way?.by !== "dissolve") return 1;
  const left = Math.min(1, Math.abs(1 - (2 * way.ms) / DISSOLVE_MS));
  return left * left * (3 - 2 * left);
}
