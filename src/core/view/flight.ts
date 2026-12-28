// Moving the gaze to something: where to look so that it fills the screen, and the way there.

import { add, diffSeconds, moment, type Moment } from "../time";
import { limit, type Gaze } from "./index";

/** The gaze with these two instants on the screen, `share` of its width apart, in its middle. */
export function gazeOver(from: Moment, to: Moment, share: number, now: Moment, width: number): Gaze {
  const seconds = diffSeconds(to, from);
  const middle = add(from, seconds / 2);
  const offset = moment(middle.day - now.day, middle.sec - now.sec);
  return limit({ offset, secPerPx: seconds / (width * share) }, now, width);
}

/**
 * Part of the way from one gaze to another, `t` from 0 to 1. The zoom changes evenly to the eye, and
 * one place on the screen stands still the whole way, as it does between two fingers.
 */
export function flight(from: Gaze, to: Gaze, t: number): Gaze {
  if (t >= 1) return to;
  const secPerPx = from.secPerPx * (to.secPerPx / from.secPerPx) ** t;
  const change = from.secPerPx - to.secPerPx;
  // At about the same zoom there is no such place, and it slides.
  const left = Math.abs(change) > 1e-6 * from.secPerPx ? (secPerPx - to.secPerPx) / change : 1 - t;
  return { offset: add(to.offset, diffSeconds(from.offset, to.offset) * left), secPerPx };
}
