// The beginning of time. What it means and why it looks this way is in DESIGN.md, "The beginning".
//
// The figures come from core/beginning. Everything is worked out per column of the screen from how
// long after the Big Bang that column is, never as one gradient across time: zoomed in, the end of
// the fog is quadrillions of px away. So every zoom, from all of time to a millisecond, is one code path.

import { FIRST_GALAXIES, FIRST_STARS } from "@/core/beginning";
import { BIG_BANG, YEAR_SECONDS, type View } from "@/core/time";
import { xOf } from "@/core/view";
import { ageLog, clamp, ease, fog, FREE_LIGHT, freeLight, logs, OPEN_MOST } from "./light";
import { drawLight } from "./light-cells";

/** How time opens. "edge" is the other answer, on /app?beginning=edge, waiting for Alex. */
export type Shape = "opening" | "edge";

const SEARING = "255,241,214";

/** The opening's half height grows with the square root of the distance, so it looks the same at every zoom. */
const OPENS = 14;
const KINDLING = logs(FIRST_STARS * 0.8, FIRST_GALAXIES);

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

// --- the first stars, and the galaxies they gather into ---

/** The sparks thin out toward here, and the ruler goes on alone. */
const LAST_SPARK = 3.2e9;

interface Spark {
  years: number;
  /** -1 to 1 within the opening. */
  height: number;
  bright: number;
  /** The widest views only have room for the first of these. */
  order: number;
  /** A star is one grain. A galaxy is a few, in px around its middle. */
  grains: readonly (readonly [number, number])[];
}

const SPARKS: readonly Spark[] = (() => {
  let seed = 1337;
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  return Array.from({ length: 230 }, () => {
    const years = FIRST_STARS * (LAST_SPARK / FIRST_STARS) ** (random() ** 0.8);
    const galaxy = years > FIRST_GALAXIES && random() < 0.45;
    const tilt = random() * Math.PI;
    const grains = Array.from({ length: galaxy ? 5 : 1 }, (_, i): readonly [number, number] => {
      if (i === 0) return [0, 0];
      const [long, short] = [(random() * 2 - 1) * 5, (random() * 2 - 1) * 1.4];
      return [long * Math.cos(tilt) - short * Math.sin(tilt), long * Math.sin(tilt) + short * Math.cos(tilt)];
    });
    return { years, height: random() + random() - 1, bright: random() ** 2, order: random(), grains };
  });
})();

function drawFirstStars(ctx: CanvasRenderingContext2D, view: View, height: number, { x: x0, openAt }: Beginning) {
  const pxPerYear = YEAR_SECONDS / view.secPerPx;
  if (x0 + LAST_SPARK * pxPerYear < 0 || x0 + FIRST_STARS * 0.8 * pxPerYear > view.width) return;
  // A billion years across a phone screen shows them all.
  const room = clamp(0.5 + (pxPerYear * 1e9) / 390);
  ctx.save();
  for (const { years, height: share, bright, order, grains } of SPARKS) {
    const x = x0 + years * pxPerYear;
    if (x < -8 || x > view.width + 8) continue;
    const age = Math.log10(years);
    const strength =
      ease(order - 0.1, order, room) *
      (0.3 + 0.7 * ease(...KINDLING, age)) *
      (1 - ease(9, Math.log10(LAST_SPARK), age)) *
      (0.25 + 0.75 * bright);
    if (strength <= 0) continue;
    const y = height / 2 + share * openAt(x) * 0.9;
    ctx.fillStyle = bright > 0.35 ? `rgb(${SEARING})` : "#FFD780";
    grains.forEach(([right, down], i) => {
      ctx.globalAlpha = i === 0 ? strength : strength * 0.45;
      ctx.beginPath();
      ctx.arc(x + right * room, y + down * room, (i === 0 ? 0.55 + 0.75 * bright : 0.5) * (0.5 + room / 2), 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.restore();
}
