// The way home from very far. The glide home sweeps past everything between, and from deep time up
// close that is seconds of blank line. So from there the gaze draws out until both ends are in view,
// crosses, and closes in on the present, along the path of van Wijk and Nuij, "Smooth and efficient
// zooming and panning" (2003): the zoom and the travel are one movement, and even to the eye.

import { add, diffSeconds, moment, type Moment } from "../time";
import { HOME, pxFromNow, type Gaze } from "./index";

/** From further than this the glide home would take more than 1.6 seconds, most of it a blur. */
const FAR_PX = 100_000;

export const isFar = (gaze: Gaze) => Math.abs(pxFromNow(gaze)) > FAR_PX;

/** Where a return ends. From afar never closer than the line opens at, so one arrives at a clock. */
export function homeFrom(gaze: Gaze): Gaze {
  return isFar(gaze) ? { ...HOME, secPerPx: Math.max(gaze.secPerPx, HOME.secPerPx) } : { ...gaze, offset: HOME.offset };
}

export interface Journey {
  /** The time it sets out from. It stays put while now moves on. */
  readonly from: Moment;
  /** How closely that is looked at. */
  readonly fromZoom: number;
  readonly toZoom: number;
}

/**
 * How far it draws out, as the path's rho squared. At the top the two ends stand 0.45 of a screen
 * apart, so from the Big Bang that is the widest view, with all of time in it.
 */
const DRAWS_OUT = 4.5;
/** Each leg takes this long, and this much more for every power of e it zooms by. */
const LEG_MS = 500;
const LEG_MS_PER_E = 27;
/** How fast it passes the top, in powers of e a ms. The legs are quicker, and it crosses here. */
const CROSSING = 0.004;

/** 0 to 1, leaving 0 at the speed `pace` and coming to rest at 1. */
const leg = (x: number, pace: number) => ((pace - 2) * x + 3 - 2 * pace) * x * x + pace * x;

/** Where it is after `ms`, or null once it has arrived. */
export function journeyAt({ from, fromZoom, toZoom }: Journey, ms: number, now: Moment): Gaze | null {
  const whole = diffSeconds(now, from);
  const apart = Math.abs(whole);
  // The path is worked out in widths of the screen, so how wide that is falls out. `r` runs along it,
  // from below 0 to above, and the top is at 0.
  const [w0, w1] = [fromZoom, toZoom].map((zoom) => (zoom * SCREEN_PX) / (DRAWS_OUT * apart));
  const start = -Math.asinh((w1 * w1 - w0 * w0 + 1) / (2 * w0));
  const end = -Math.asinh((w1 * w1 - w0 * w0 - 1) / (2 * w1));
  const [out, back] = [-start, end].map((e) => LEG_MS + LEG_MS_PER_E * e);
  if (ms >= out + back) return null;

  const r = ms < out ? start * leg(1 - ms / out, (CROSSING * out) / -start) : end * leg((ms - out) / back, (CROSSING * back) / end);
  // Each half is measured from its own end. From the other, a second would be lost to rounding.
  const outward = r < 0;
  const secPerPx = outward ? (fromZoom * Math.cosh(start)) / Math.cosh(r) : (toZoom * Math.cosh(end)) / Math.cosh(r);
  const gone = whole * (outward ? (w0 * Math.sinh(r - start)) / Math.cosh(r) : (w1 * Math.sinh(end - r)) / Math.cosh(r));
  if (!outward) return { offset: moment(0, -gone), secPerPx };
  const center = add(from, gone);
  return { offset: moment(center.day - now.day, center.sec - now.sec), secPerPx };
}
/** A phone's width. On a wider screen it draws out as far, and more fits. */
const SCREEN_PX = 390;
