// Takes the place of src/app/app/line/beginning.ts (build.mjs). It is the web's own, once the phone can draw the light
// (Kairoscope/Line/Light.swift). Until then, and where it never can, the line is plain there: it would be dim in a fog that nobody sees.

import * as web from "@/app/app/line/beginning";
import { roomFor } from "@/app/app/line/first-stars";
import { BIG_BANG, type View } from "@/core/time";
import { xOf } from "@/core/view";

export type { Beginning, Shape } from "@/app/app/line/beginning";

/**
 * How far off the beginning may be when the light gets ready, in screens: some 13,000 years are on a phone's then, more than a life
 * needs, and there are about seven pinches left. The first time ever a phone may take more than a second for it.
 */
const SOON = 1e6;
let isReady = false;
let isAsked = false;
let isLate = false;

/** What this frame was given has the light. */
let isLit = false;

/** The light can be drawn. From the next frame on, it is. */
export const setLights = (is: boolean) => void (isReady = is);

export function beginningOf(view: View, height: number, shape: web.Shape): web.Beginning {
  isLit = isReady;
  if (isLit) return web.beginningOf(view, height, shape);
  const x = xOf(BIG_BANG, view);
  const plain = { x, shape, fogAt: () => 0, litAt: () => 0, openAt: () => Infinity };
  // Or the stars are, which are long after it.
  if (!isAsked && (x > -SOON * view.width || roomFor(view, plain) !== null)) {
    isAsked = true;
    native.tell("light", "");
  }
  // In view, and there is none yet.
  if (!isLate && x > 0 && x < view.width) {
    isLate = true;
    native.tell("light late", "");
  }
  return plain;
}

export const drawBeginning: typeof web.drawBeginning = (...all) => {
  if (isLit) web.drawBeginning(...all);
};
