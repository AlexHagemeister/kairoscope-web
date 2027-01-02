// The beginning of time. What it means and why it looks this way is in DESIGN.md, "The beginning".
//
// The figures come from core/beginning. Everything is worked out per column of the screen from how
// long after the Big Bang that column is, never as one gradient across time: zoomed in, the end of
// the fog is quadrillions of px away. So every zoom, from all of time to a millisecond, is one code path.

import { BIG_BANG, type View } from "@/core/time";
import { xOf } from "@/core/view";
import { drawFirstStars } from "./first-stars";
import { ageLog, clamp, fog, FREE_LIGHT, freeLight, OPEN_MOST, SEARING } from "./light";
import { drawLight } from "./light-cells";

/** How time opens. "edge" is the other answer, on /app?beginning=edge, waiting for Alex. */
export type Shape = "opening" | "edge";

/** The opening's half height grows with the square root of the distance, so it looks the same at every zoom. */
export const OPENS = 14;

/** Everything drawing needs to know about where the beginning is in a view. */
export interface Beginning {
  /** The Big Bang, in px. Nothing is drawn left of it. */
  x: number;
  shape: Shape;
  /** How much fog there is at `x`, 0 to 1. */
  fogAt(x: number): number;
  /** How bright it is behind the ruler at `x`: 0 in the dark, 1 in the fog. */
  litAt(x: number): number;
  /** Half the height of what has opened by `x`, in px. A tick is no taller. */
  openAt(x: number): number;
}

export function beginningOf(view: View, height: number, shape: Shape): Beginning {
  const x0 = xOf(BIG_BANG, view);
  const most = height * OPEN_MOST;
  return {
    x: x0,
    shape,
    fogAt: (x) => fog(ageLog(x, x0, view)),
    litAt: (x) => clamp((freeLight(ageLog(x, x0, view)) / FREE_LIGHT) * 2),
    openAt: (x) => (shape === "edge" ? most : most * Math.tanh((OPENS * Math.sqrt(Math.max(0, x - x0)) + 2) / most)),
  };
}

/** `ms` stirs the fog, unless the phone asks for calm. `clouds` is how much it billows, 0 to 1. */
export function drawBeginning(
  ctx: CanvasRenderingContext2D,
  view: View,
  height: number,
  beginning: Beginning,
  ms: number,
  calm: boolean,
  clouds: number,
) {
  const { x, shape } = beginning;
  drawLight(ctx, view, height, beginning, ms, calm, clouds);
  if (x > view.width) return;
  drawFirstStars(ctx, view, height, beginning);
  if (x < 0) return;
  // The first instant, a hair of light where everything starts.
  const reach = shape === "edge" ? height * OPEN_MOST : 9;
  const hair = ctx.createLinearGradient(0, height / 2 - reach, 0, height / 2 + reach);
  hair.addColorStop(0, `rgba(${SEARING},0)`);
  hair.addColorStop(0.5, `rgba(${SEARING},0.9)`);
  hair.addColorStop(1, `rgba(${SEARING},0)`);
  ctx.fillStyle = hair;
  ctx.fillRect(x, height / 2 - reach, 1.3, 2 * reach);
}
