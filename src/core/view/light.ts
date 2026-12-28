// Holding on to the light. Fully zoomed out, the Big Bang stands so near the left edge that no two
// fingers can close around it. A pinch zooms around the point between the fingers, so one that means
// the light would push it off the screen. One that starts near it holds the light itself instead.

import { add, BIG_BANG, moment, YEAR_SECONDS, type Moment } from "../time";
import { viewOf, xOf, zoom, type Gaze } from "./index";

/** As close as a person aiming at something can be asked to come: the width of a touch. */
const AIM_PX = 44;
/** The point between two fingers hardly gets closer to the edge of the screen than this. */
const REACH_PX = 60;
/** Until this much time after the light is wider than a touch, nothing beside it can be meant. */
const FIRST_THINGS = 1e9 * YEAR_SECONDS;

/** As shares of the screen's width: held, the light comes to rest between these. */
const REST = [0.25, 0.5] as const;
/** How fast it comes: zooming in by this power of e brings it all but a third of the way. */
const COMES_BY = 0.6;

export type Zoom = typeof zoom;

/**
 * How a pinch that starts with its middle at `x` zooms. Ask once, when the second finger lands, so a
 * pinch never changes its mind.
 */
export function zoomFrom(gaze: Gaze, x: number, now: Moment, width: number): Zoom {
  return nearLight(gaze, x, now, width) ? zoomOnLight : zoom;
}

/** Whether a finger there means the light. Left of it there is nothing else to mean. */
function nearLight(gaze: Gaze, x: number, now: Moment, width: number): boolean {
  const light = xOf(BIG_BANG, viewOf(gaze, now, width));
  if (light < 0 || light > width) return false;
  const beside = FIRST_THINGS / gaze.secPerPx < AIM_PX ? Math.max(light, REACH_PX) : light;
  return x <= beside + AIM_PX;
}

/**
 * Like `zoom`, for a pinch that holds the light. Zooming in, the light goes where the fingers go, and
 * comes in between them, as far as leaves a good view of what follows it. It moves only as they zoom,
 * so it never jumps. Zooming out already brings it to the fingers.
 */
function zoomOnLight(gaze: Gaze, factor: number, fromX: number, toX: number, now: Moment, width: number): Gaze {
  const zoomed = zoom(gaze, factor, fromX, toX, now, width);
  const { secPerPx } = zoomed;
  if (secPerPx > gaze.secPerPx) return zoomed;
  const carried = xOf(BIG_BANG, viewOf(gaze, now, width)) + toX - fromX;
  const rest = Math.min(REST[1] * width, Math.max(REST[0] * width, toX));
  const x = rest + (carried - rest) * (secPerPx / gaze.secPerPx) ** (1 / COMES_BY);
  const center = add(BIG_BANG, (width / 2 - x) * secPerPx);
  return { offset: moment(center.day - now.day, center.sec - now.sec), secPerPx };
}
