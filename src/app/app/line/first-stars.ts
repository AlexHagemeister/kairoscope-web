// The first stars, and the galaxies they gather into. What they mean is in DESIGN.md, "The beginning". In the iPhone app a shader
// draws them (ios/Kairoscope/Line/Light.swift), from the same sparks (ios/core/build.mjs).

import { FIRST_GALAXIES, FIRST_STARS } from "@/core/beginning";
import { YEAR_SECONDS, type View } from "@/core/time";
import type { Beginning } from "./beginning";
import { clamp, ease, logs, SEARING } from "./light";

const KINDLING = logs(FIRST_STARS * 0.8, FIRST_GALAXIES);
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

export const SPARKS: readonly Spark[] = (() => {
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

/** Within this much of its order a spark comes on as there is more room. */
export const COMES_ON = 0.1;
/** They lie anywhere in this share of the opening. */
export const WITHIN = 0.9;

/** How strong a spark is once there is room for it, and the colors and sizes of its grains, the first in its middle. In px. */
export const glimmer = ({ years, bright }: Spark) =>
  (0.3 + 0.7 * ease(...KINDLING, Math.log10(years))) * (1 - ease(9, Math.log10(LAST_SPARK), Math.log10(years))) * (0.25 + 0.75 * bright);
export const colorOf = ({ bright }: Spark) => (bright > 0.35 ? SEARING : "255,215,128"); // #FFD780
export const grainOf = ({ bright }: Spark, i: number) => (i === 0 ? { radius: 0.55 + 0.75 * bright, share: 1 } : { radius: 0.5, share: 0.45 });

/** How much room there is for them, 0 to 1, or null where none are in view. */
export function roomFor(view: View, { x: x0 }: Beginning): number | null {
  const pxPerYear = YEAR_SECONDS / view.secPerPx;
  if (x0 + LAST_SPARK * pxPerYear < 0 || x0 + FIRST_STARS * 0.8 * pxPerYear > view.width) return null;
  // A billion years across a phone screen shows them all.
  return clamp(0.5 + (pxPerYear * 1e9) / 390);
}

export function drawFirstStars(ctx: CanvasRenderingContext2D, view: View, height: number, beginning: Beginning) {
  const room = roomFor(view, beginning);
  if (room === null) return;
  const pxPerYear = YEAR_SECONDS / view.secPerPx;
  ctx.save();
  for (const spark of SPARKS) {
    const x = beginning.x + spark.years * pxPerYear;
    if (x < -8 || x > view.width + 8) continue;
    const strength = ease(spark.order - COMES_ON, spark.order, room) * glimmer(spark);
    if (strength <= 0) continue;
    const y = height / 2 + spark.height * beginning.openAt(x) * WITHIN;
    ctx.fillStyle = `rgb(${colorOf(spark)})`;
    spark.grains.forEach(([right, down], i) => {
      const { radius, share } = grainOf(spark, i);
      ctx.globalAlpha = strength * share;
      ctx.beginPath();
      ctx.arc(x + right * room, y + down * room, radius * (0.5 + room / 2), 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.restore();
}
