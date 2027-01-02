// The light at the beginning, in numbers: where it is, and what it is like in each column of the screen. What it means is in
// DESIGN.md, "The beginning" and "The light". light-cells.ts draws it here, and a shader in the iPhone app, both from these.

import { FOG_CLEARS_FROM, GLOW_IS_GONE, LIGHT_IS_FREE } from "@/core/beginning";
import { BIG_BANG, YEAR_SECONDS, type View } from "@/core/time";
import type { Beginning } from "./beginning";

export const SEARING = "255,241,214";

/** The opening stops here, as a share of the screen's height, leaving room above and below. */
export const OPEN_MOST = 0.25;

/** How bright the light is, 0 to 1. Fog, from its cool end to the first second. */
const FOG_LIGHT = [0.31, 0.56] as const;
/** The light the moment it is free. */
export const FREE_LIGHT = 0.2;
/** Extra light where the fog ends: the wall that the oldest light comes from. */
export const WALL_LIGHT = 0.16;
/** How far the clouds tear that wall, in powers of ten of time. */
export const TORN = 0.1;
/** How much the fog's clouds vary its light. */
export const CLOUDS = 0.62;
/** Dark gaps can be deep. Bright billows vary it only by this share of that, so they stay dim enough to read a label over. */
export const BRIGHT = 0.6;
/** How much the clouds move the fog's own outline. */
export const OUTLINE = 0.17;
/** The glow at the Big Bang itself, in px and not in time, so it is there from the widest view on. */
const GLOW = [{ px: 8, light: 0.72 }, { px: 44, light: 0.2 }] as const;
/** Past this many px the glow is gone. */
const GLOW_REACH = 240;

export const clamp = (value: number) => Math.min(1, Math.max(0, value));
/** 0 at `from`, 1 at `to`, eased at both ends. */
export function ease(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}
export const logs = (from: number, to: number) => [Math.log10(from), Math.log10(to)] as const;
export const CLEARING = logs(FOG_CLEARS_FROM, LIGHT_IS_FREE);
const FADING = logs(LIGHT_IS_FREE, GLOW_IS_GONE);
/** The first second, in years, as a power of ten. */
const FIRST_SECOND = -Math.log10(YEAR_SECONDS);

/** Years after the Big Bang at `x`, as a power of ten. */
export const ageLog = (x: number, x0: number, view: View) =>
  Math.log10((Math.max(0.5, x - x0) * view.secPerPx) / YEAR_SECONDS);
export const fog = (age: number) => 1 - ease(...CLEARING, age);
/** The light once it is free, stretching out of sight. */
export const freeLight = (age: number) => FREE_LIGHT * (1 - ease(...FADING, age)) ** 1.6;

/** The light is worked out for squares this wide, and smoothed when drawn. */
export const CELL_PX = 4;
/** Squares worked out past either end, because smoothing reads its neighbors. */
const SPARE = 4;
/** A flight can leave the fog in a single frame, so the light fades out behind it. */
const FADE_MS = 450;

export interface Shown {
  /** The squares, from the left edge of the screen, and as many over the line as under it. */
  columns: number;
  rows: number;
  /** How far up and down they go, in px. */
  reach: number;
  /** Nothing exists before it, so the light ends on this exact px. */
  from: number;
  strength: number;
  /** The columns to work out anew, from and up to. Null while the light is as it was. */
  fill: readonly [number, number] | null;
}

/** How far up and down from the line the squares go on a screen this tall, in px. The stars lie within that. */
export const reachOf = (height: number) => Math.ceil((height * OPEN_MOST * 1.55) / CELL_PX) * CELL_PX;

/** Follows the light from frame to frame. Gives null where there is none. */
export function createLight() {
  let columns = 0;
  let rows = 0;
  /** The view the squares hold, when nothing in it moves. */
  let still = "";
  /** Where the light was last on the screen, and when. */
  let from = 0;
  let seen = -Infinity;

  return function next(view: View, height: number, { x: x0 }: Beginning, ms: number, calm: boolean): Shown | null {
    const { width, secPerPx } = view;
    const end = Math.min(width, x0 + Math.max(GLOW_REACH, (GLOW_IS_GONE * YEAR_SECONDS) / secPerPx));
    const visible = end > 0 && x0 < width;
    // Without motion the whole line fades instead, and nothing may linger at the present.
    if (!visible && (calm || ms - seen > FADE_MS)) return null;
    const reach = reachOf(height);
    const across = Math.ceil(width / CELL_PX) + 1;
    if (across !== columns || rows !== (2 * reach) / CELL_PX) {
      [columns, rows, still, seen] = [across, (2 * reach) / CELL_PX, "", -Infinity];
    }
    let isNew = false;
    if (visible) {
      // Only fog moves by itself. Without it, the light is worked out once and rests.
      const moves = ageLog(Math.max(0, x0), x0, view) < CLEARING[1] + 2 * TORN;
      const now = moves ? "" : `${x0.toFixed(2)} ${secPerPx.toPrecision(6)} ${height}`;
      isNew = now === "" || now !== still;
      still = now;
      from = Math.max(0, x0);
      seen = ms;
    }
    return {
      columns, rows, reach, from,
      strength: clamp(1 - (ms - seen) / FADE_MS),
      fill: isNew ? [Math.max(0, Math.floor(x0 / CELL_PX) - SPARE), Math.min(columns, Math.ceil(end / CELL_PX) + SPARE)] : null,
    };
  };
}

/** What all squares of a column share. */
export interface Column {
  /** 0 to 255. */
  red: number;
  green: number;
  blue: number;
  age: number;
  foggy: number;
  /** How bright the fog is here, the light once it is free, and the two together as it is without clouds. */
  fogLight: number;
  free: number;
  base: number;
  glow: number;
  /** How much the clouds do, 0 to 1, and whether they tear the wall. */
  clouds: number;
  torn: boolean;
  /** Half the height of the opening. */
  open: number;
}

/** `billows` is how much the fog billows, 0 to 1. */
export function columnAt(x: number, view: View, { x: x0, openAt }: Beginning, billows: number): Column {
  const age = ageLog(x, x0, view);
  const near = Math.max(0, x - x0);
  const foggy = fog(age);
  const left = 1 - ease(...FADING, age);
  const heat = clamp((CLEARING[1] - age) / (CLEARING[1] - FIRST_SECOND));
  let glow = 0;
  for (const { px, light } of GLOW) glow += light * Math.exp(-near / px);
  glow *= 1 - ease(GLOW_REACH / 2, GLOW_REACH, near);

  const fogLight = FOG_LIGHT[0] + (FOG_LIGHT[1] - FOG_LIGHT[0]) * heat;
  const free = freeLight(age);
  const base = foggy * fogLight + (1 - foggy) * free;
  // From the deep amber of the last of the light, through gold, to a warm white.
  const amber = (base / (base + glow)) * (1 - left);
  const white = clamp(0.8 * heat * foggy + glow);
  const red = 255 - 40 * amber;
  const green = 178 + 54 * white - 56 * amber;
  const blue = 82 + 104 * white - 44 * amber;
  const torn = age > CLEARING[0] - 2 * TORN && age < CLEARING[1] + 2 * TORN;
  // Calm around the point itself, so the light leaves it whole.
  const clouds = foggy > 0 || torn ? billows * ease(0, 70, near) : 0;
  return { red, green, blue, age, foggy, fogLight, free, base, glow, clouds, torn, open: openAt(x) };
}

// --- where the clouds are ---

const DAY_SECONDS = 86_400;
/** Their tile is this many steps wide and high (light-cells.ts). */
export const TILE = 256;
/** Two copies of it drift past each other, so the fog churns and never slides: steps a second along and across, of each. */
export const DRIFT = [0.9, 0.5, -0.8, -0.4] as const;

export interface Layer {
  /** Tile steps per px, and where the middle of the screen falls on the tile. */
  scale: number;
  along: number;
  across: number;
  weight: number;
}

/**
 * The clouds belong to the time they are at, so they move with the ruler when you drag, and grow as
 * you zoom in. A tile covers a power of two of seconds. As one grows too large, the next takes over.
 */
export function cloudLayers(view: View): Layer[] {
  const zoom = Math.log2(view.secPerPx * 640);
  const size = Math.floor(zoom) + 1;
  const small = size - zoom;
  // The days and the rest apart: as one number, seconds this far out would step.
  const days = (view.center.day - BIG_BANG.day) * DAY_SECONDS;
  const rest = view.center.sec - BIG_BANG.sec;
  return [size, size + 1].map((power, i) => {
    const period = 2 ** power;
    const share = i === 0 ? small : 1 - small;
    return {
      scale: (TILE * view.secPerPx) / period,
      along: (((days % period) + (rest % period)) / period) * TILE,
      across: ((((power * 97) % TILE) + TILE) % TILE),
      weight: share / Math.hypot(small, 1 - small),
    };
  });
}
