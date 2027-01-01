// Where the person is looking: how far from now, and how closely. Pure, so a native app reuses it.
//
// THE GAZE holds the distance from now to the middle of the screen, never the instant there. So the
// dot is wherever now falls, a gaze resting on the present follows it exactly for as long as you
// like, and nothing adds up from frame to frame. A clock that jumps moves the gaze with it. Only near
// the Big Bang does the gaze keep its instant instead: see `rest`.

import { add, BIG_BANG, compare, countsFromBigBang, diffSeconds, moment, type Moment, type View } from "../time";

export interface Gaze {
  /**
   * From now to the middle of the screen, as whole days plus seconds, split like a Moment. One
   * number of seconds would step by 150 px at the closest zoom a million years back.
   */
  readonly offset: Moment;
  /** Zoom: how many seconds one pixel covers. */
  readonly secPerPx: number;
}

const ZERO = moment(0, 0);

/** At the present, with one second every 60 px. */
export const HOME: Gaze = { offset: ZERO, secPerPx: 1 / 60 };

/** Millisecond ticks 40 px apart. */
export const CLOSEST = 0.001 / 40;

/** With the present in the middle, the Big Bang is this many px from the left edge at full zoom-out. */
const BIG_BANG_INSET_PX = 28;

/** The widest zoom: all of time fits between the left edge and the middle, on any screen. */
export function widest(now: Moment, width: number): number {
  return diffSeconds(now, BIG_BANG) / Math.max(1, width / 2 - BIG_BANG_INSET_PX);
}

export function isWidest(gaze: Gaze, now: Moment, width: number): boolean {
  // Now moves, so the widest zoom grows a hair wider every minute.
  return gaze.secPerPx >= widest(now, width) * (1 - 1e-9);
}

export function viewOf(gaze: Gaze, now: Moment, width: number): View {
  const center = moment(now.day + gaze.offset.day, now.sec + gaze.offset.sec);
  return { center, secPerPx: gaze.secPerPx, width };
}

/** Where an instant falls, in px from the left edge. */
export function xOf(at: Moment, view: View): number {
  return view.width / 2 + diffSeconds(at, view.center) / view.secPerPx;
}

/** The instant under a point, in px from the left edge. */
export function momentAt(x: number, view: View): Moment {
  return add(view.center, (x - view.width / 2) * view.secPerPx);
}

/** How far the middle of the screen is from the present, in px. Negative in the past. */
export function pxFromNow(gaze: Gaze): number {
  return diffSeconds(gaze.offset, ZERO) / gaze.secPerPx;
}

/** Moves the gaze by px: negative looks further back. */
export function travel(gaze: Gaze, px: number): Gaze {
  return { ...gaze, offset: add(gaze.offset, px * gaze.secPerPx) };
}

/** Zooms so that the instant at `fromX` ends up at `toX`. A factor above 1 zooms out. */
export function zoom(gaze: Gaze, factor: number, fromX: number, toX: number, now: Moment, width: number): Gaze {
  const secPerPx = clampZoom(gaze.secPerPx * factor, now, width);
  const seconds = (fromX - width / 2) * gaze.secPerPx - (toX - width / 2) * secPerPx;
  return { offset: add(gaze.offset, seconds), secPerPx };
}

function clampZoom(secPerPx: number, now: Moment, width: number): number {
  return Math.min(widest(now, width), Math.max(CLOSEST, secPerPx));
}

/**
 * Keeps the middle of the screen between the Big Bang and as far ahead as the Big Bang is behind,
 * and the zoom within what this screen allows. Run it every frame: now moves, and screens turn.
 */
export function limit(gaze: Gaze, now: Moment, width: number): Gaze {
  const secPerPx = clampZoom(gaze.secPerPx, now, width);
  const back = moment(BIG_BANG.day - now.day, BIG_BANG.sec - now.sec);
  const ahead = moment(-back.day, -back.sec);
  let { offset } = gaze;
  if (compare(offset, back) < 0) offset = back;
  else if (compare(offset, ahead) > 0) offset = ahead;
  return offset === gaze.offset && secPerPx === gaze.secPerPx ? gaze : { offset, secPerPx };
}

/**
 * Run it every frame, with the last frame's now. Looking back, the past flows by as now moves on. But
 * where time is counted from the Big Bang, the gaze rests on the time it is at: "one second after"
 * would otherwise be gone a second later. So it does everywhere while it `holds`, such as on what is being added.
 */
export function rest(gaze: Gaze, before: Moment, now: Moment, holds = false): Gaze {
  const center = moment(before.day + gaze.offset.day, before.sec + gaze.offset.sec);
  if (!holds && !countsFromBigBang(center, gaze.secPerPx)) return gaze;
  return { ...gaze, offset: moment(center.day - now.day, center.sec - now.sec) };
}

/** The prototype closes 12% of the distance in each frame, at 60 frames a second. */
const RETURN_PER_FRAME = 0.88;
const FRAME_MS = 1000 / 60;

/** One step of the glide back to the present. It ends exactly on it, at an offset of zero. */
export function glideHome(gaze: Gaze, elapsedMs: number): Gaze {
  const left = diffSeconds(gaze.offset, ZERO) * RETURN_PER_FRAME ** (elapsedMs / FRAME_MS);
  const offset = Math.abs(left / gaze.secPerPx) < 0.5 ? ZERO : moment(0, left);
  return { ...gaze, offset };
}

export function isHome(gaze: Gaze): boolean {
  return compare(gaze.offset, ZERO) === 0;
}

export { flight, gazeOver } from "./flight";
export { endOf, startReturn, stepReturn, strengthOf, type Return } from "./home";
export { zoomFrom, type Zoom } from "./light";
export { looksStill, PINCH_PX } from "./still";
export { AT_PRESENT_PX, slid, SLIDE_GLIDE_MS, SLOW_PX as SLOW_SLIDE_PX, TAP_PX, thumbDown, thumbHolds, thumbTo, type Thumb } from "./thumb";
