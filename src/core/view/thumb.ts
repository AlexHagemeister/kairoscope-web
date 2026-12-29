// One thumb does both: sideways it travels, up and down it zooms. This tells which one is meant, how
// far a slide zooms, and what holds still under it. All of it is about how it feels in the hand, so a
// native app takes these as they are. Lengths are in px, times in ms.

import { type Moment } from "../time";
import { pxFromNow, zoom, type Gaze } from "./index";
import { zoomFrom, type Zoom } from "./light";

/** A finger that goes further than this is not tapping. It drags, until it is clear that it slides. */
export const TAP_PX = 10;
/**
 * A slide zooms when it has gone this far, this much more up and down than sideways. The rest is
 * travel. A thumb often dips as it lands, and nearer than this that is all there is to see.
 */
const JUDGED_PX = 20;
const STEEPER = 1.5;
/**
 * Pulled in from the far side of the screen, a thumb sets out steeply and its arc then bends sideways.
 * So for this far a zoom is on trial: once its last stretch goes more sideways than up and down, it
 * was travel all along.
 */
const TRIAL_PX = 140;
const LAST_PX = 20;
/**
 * It can turn from one to the other without lifting: it stops, then sets out clearly the other way.
 * The stop is what tells a turn from the arc a thumb moves in, which can end square to where it began.
 */
const STOP_MS = 150;
/** Still, but for a tremble. */
const STILL_PX = 6;
/** Clearly: this far from where it stopped, and this many times more the other way. */
const TURN_PX = 24;
const TURNED = 3;

/**
 * A slow slide zooms by a factor of e in this many px, and a sweep in this many. The slow one also tells
 * how fast a finger a zoom is worth, so that a slide stops and glides where a drag would.
 */
export const SLOW_PX = 120;
const SWEEP_PX = 50;
/** Up and down, in px a ms: slow is below the first, a sweep is above the second. */
const SLOW = 0.2;
const SWEEP = 1.2;
/** After a slide the zoom glides for less long than a drag does, so that a flick adds less than it did. */
export const SLIDE_GLIDE_MS = 80;
/** Speed is an average that forgets this fast, so the zoom does not shiver with it. */
const SPEED_MS = 40;

/** The present is at the middle of the screen, to the eye, when it is no further from it than this. */
export const AT_PRESENT_PX = 30;

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Moved extends Point {
  readonly t: number;
}

/** A finger on its way, from the touch on. */
export interface Thumb {
  /** Null until it has gone far enough to tell. */
  readonly means: "travel" | "zoom" | null;
  readonly at: Moved;
  /** Where it came down or last stopped, while its way from there is still to be judged. */
  readonly from: Point | null;
  /** While a zoom is on trial: where it began, and a point it pulls behind it. */
  readonly trial: { readonly began: Point; readonly tail: Point } | null;
  /** It was called a zoom until this move, and it was travel all along. */
  readonly undone: boolean;
  /** Where it has been since, but for a tremble. */
  readonly still: Moved;
  /** Up and down, never negative. */
  readonly speed: number;
}

export function thumbDown(x: number, y: number, t: number): Thumb {
  const at = { x, y, t };
  return { means: null, at, from: at, still: at, trial: null, undone: false, speed: 0 };
}

/** The finger moved there. */
export function thumbTo(thumb: Thumb, x: number, y: number, t: number): Thumb {
  const at = { x, y, t };
  const speed = speedAt(thumb, at);
  let { means, from, still, trial } = thumb;
  let undone = false;
  if (apart(still, at) > STILL_PX) {
    // The first stop is the touch itself, and that is judged by itself.
    if (means && t - still.t >= STOP_MS) from = still;
    still = at;
  }
  if (from) {
    const [across, along] = [Math.abs(x - from.x), Math.abs(y - from.y)];
    const far = Math.hypot(across, along);
    if (!means && far > JUDGED_PX) {
      means = along > STEEPER * across ? "zoom" : "travel";
      if (means === "zoom") trial = { began: from, tail: at };
      from = null;
    } else if (means && far > TURN_PX) {
      if (means === "travel" && along > TURNED * across) means = "zoom";
      else if (means === "zoom" && across > TURNED * along) means = "travel";
      from = trial = null;
    }
  } else if (trial) {
    const { began, tail } = trial;
    const far = apart(tail, at);
    if (far >= LAST_PX && Math.abs(x - tail.x) > Math.abs(y - tail.y)) {
      means = "travel";
      undone = true;
      trial = null;
    } else if (apart(began, at) > TRIAL_PX) trial = null;
    else if (far > LAST_PX) {
      const slack = 1 - LAST_PX / far;
      trial = { began, tail: { x: tail.x + (x - tail.x) * slack, y: tail.y + (y - tail.y) * slack } };
    }
  }
  return { means, at, from, still, trial, undone, speed };
}

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function speedAt({ speed, at }: Thumb, { y, t }: Moved): number {
  const ms = Math.max(0, t - at.t);
  const px = Math.abs(y - at.y);
  const keep = Math.exp(-ms / SPEED_MS);
  return speed * keep + (ms > 0 ? (px / ms) * (1 - keep) : px / SPEED_MS);
}

/**
 * How far that move zoomed, as a natural log. Up zooms out, above 0: it pushes the line away, and down
 * draws it close.
 */
export function slid(before: Thumb, after: Thumb): number {
  return after.means === "zoom" ? (before.at.y - after.at.y) / pxPerE(after.speed) : 0;
}

/** Precise when slow, and far when swept. */
function pxPerE(speed: number): number {
  const t = Math.min(1, Math.max(0, (speed - SLOW) / (SWEEP - SLOW)));
  return SLOW_PX * (SWEEP_PX / SLOW_PX) ** (t * t * (3 - 2 * t));
}

/**
 * What a slide zooms around. Ask once, when it begins to zoom. Not the thumb, which rests at one side:
 * the present while the eye finds it at the middle, so home stays home, and otherwise the middle, whose
 * time the caption tells. Beside the light, the middle holds on to it as two fingers there do.
 */
export function thumbHolds(gaze: Gaze, now: Moment, width: number): { x: number; zoom: Zoom } {
  const middle = width / 2;
  const present = -pxFromNow(gaze);
  if (Math.abs(present) <= AT_PRESENT_PX) return { x: middle + present, zoom };
  return { x: middle, zoom: zoomFrom(gaze, middle, now, width) };
}
