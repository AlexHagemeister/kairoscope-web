// The veil of uncertainty at the start of time. One answer, made to be cheap to change: the line
// loses strength over its first billions of years, and a faint haze takes its place and
// carries on to the left, where there is nothing to know.
//
// The veil is a stretch of time, not of screen, so zooming in never finds a sharp edge. Within the
// 20 million years by which the date of the Big Bang is uncertain, nothing is drawn but the haze.

import { BIG_BANG, BIG_BANG_UNCERTAINTY_YEARS, type View } from "@/core/time";
import { xOf } from "@/core/view";

/** How much of the line's beginning is veiled. */
const VEIL_YEARS = 4e9;
/** Below 1, the line holds on longer before it goes. */
const FADE_POWER = 0.7;
/** The haze thins out over twice that, so it never looks like it has an edge. */
const HAZE_YEARS = 8e9;
/** The haze at its thickest, from the Big Bang back. The dot's glow is 0.10. */
const HAZE_ALPHA = 0.08;
/** How far the haze reaches above and below the line, as a share of the screen's height. */
const HAZE_REACH = 0.17;

const YEAR_SECONDS = 31_557_600;

/** Where the line starts to show, and where it is at full strength, in px. */
export interface Veil {
  startX: number;
  endX: number;
}

export function veilOf(view: View): Veil {
  const x = xOf(BIG_BANG, view);
  const pxPerYear = YEAR_SECONDS / view.secPerPx;
  return { startX: x + BIG_BANG_UNCERTAINTY_YEARS * pxPerYear, endX: x + VEIL_YEARS * pxPerYear };
}

/** 0 to 1: how strongly anything at `x` is drawn. */
export function strengthAt(x: number, { startX, endX }: Veil): number {
  if (x >= endX) return 1;
  if (x <= startX) return 0;
  return ((x - startX) / (endX - startX)) ** FADE_POWER;
}

/** Past this a canvas gradient loses its precision. */
const MAX_RADIUS_PX = 20_000;

export interface Haze {
  /** The Big Bang. The haze is even to the left of it, and thins out over `radiusX` to the right. */
  x: number;
  radiusX: number;
  radiusY: number;
  alpha: number;
}

/** Null when none of it is on the screen. */
export function hazeAt(view: View, height: number): Haze | null {
  const middle = view.width / 2;
  let x = xOf(BIG_BANG, view);
  let radiusX = (HAZE_YEARS * YEAR_SECONDS) / view.secPerPx;
  if (x + radiusX < 0) return null;
  if (radiusX > MAX_RADIUS_PX) {
    // Zoomed in this far, the haze barely changes across the screen. Shrink it around the middle.
    x = middle + ((x - middle) * MAX_RADIUS_PX) / radiusX;
    radiusX = MAX_RADIUS_PX;
  }
  return { x, radiusX, radiusY: height * HAZE_REACH, alpha: HAZE_ALPHA };
}

/**
 * The zoom to write the caption for. Where the line is gone, a day or a time of day would claim to
 * know what nobody knows, so there it only counts the years.
 */
export function captionZoom(view: View): number {
  const unknown = strengthAt(view.width / 2, veilOf(view)) === 0;
  return unknown ? Math.max(view.secPerPx, 1e6 * YEAR_SECONDS) : view.secPerPx;
}
