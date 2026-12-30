// Whether a line on its way somewhere can be seen to move.

import { diffSeconds } from "../time";
import type { Gaze } from "./index";

/** A zoom by a factor of e counts as this many px of a pinch. A slide has its own (SLOW_PX in thumb.ts). */
export const PINCH_PX = 300;
/** In px per ms. At this the last of a flight takes less than a px. */
const STILL = 0.02;

/** From one frame to the next, `elapsed` ms later. */
export function looksStill(was: Gaze, is: Gaze, elapsed: number): boolean {
  const traveled = Math.abs(diffSeconds(is.offset, was.offset)) / is.secPerPx;
  const zoomed = PINCH_PX * Math.abs(Math.log(is.secPerPx / was.secPerPx));
  return traveled + zoomed < STILL * elapsed;
}
