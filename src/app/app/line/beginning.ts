// The beginning of time. What it means and why it looks this way is in DESIGN.md, "The beginning".
//
// The figures come from core/beginning. Everything is worked out per column of the screen from how
// long after the Big Bang that column is, never as one gradient across time: zoomed in, the end of
// the fog is quadrillions of px away. So every zoom, from all of time to a millisecond, is one code path.

import { FIRST_GALAXIES, FIRST_STARS, FOG_CLEARS_FROM, GLOW_IS_GONE, LIGHT_IS_FREE } from "@/core/beginning";
import { BIG_BANG, YEAR_SECONDS, type View } from "@/core/time";
import { xOf } from "@/core/view";

/** How time opens. "edge" is the other answer, on /app?beginning=edge, waiting for Alex. */
export type Shape = "opening" | "edge";

const SEARING = "255,241,214";

/** The opening's half height grows with the square root of the distance, so it looks the same at every zoom. */
const OPENS = 14;
/** And stops here, as a share of the screen's height, leaving room above and below. */
const OPEN_MOST = 0.25;

/** How bright the light is, 0 to 1. Fog, from its cool end to the first second. */
const FOG_LIGHT = [0.31, 0.56] as const;
/** The light the moment it is free. */
const FREE_LIGHT = 0.2;
/** Extra light where the fog ends: the wall that the oldest light comes from. */
const WALL_LIGHT = 0.16;
/** How far the clouds tear that wall, in powers of ten of time. */
const TORN = 0.1;
/** How much the fog's clouds vary its light. */
const CLOUDS = 0.62;
/** The glow at the Big Bang itself, in px and not in time, so it is there from the widest view on. */
const GLOW = [{ px: 8, light: 0.72 }, { px: 44, light: 0.2 }] as const;
/** Past this many px the glow is gone. */
const GLOW_REACH = 240;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
/** 0 at `from`, 1 at `to`, eased at both ends. */
function ease(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}
const logs = (from: number, to: number) => [Math.log10(from), Math.log10(to)] as const;
const CLEARING = logs(FOG_CLEARS_FROM, LIGHT_IS_FREE);
const FADING = logs(LIGHT_IS_FREE, GLOW_IS_GONE);
const KINDLING = logs(FIRST_STARS * 0.8, FIRST_GALAXIES);
/** The first second, in years, as a power of ten. */
const FIRST_SECOND = -Math.log10(YEAR_SECONDS);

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

/** Years after the Big Bang at `x`, as a power of ten. */
const ageLog = (x: number, x0: number, view: View) =>
  Math.log10((Math.max(0.5, x - x0) * view.secPerPx) / YEAR_SECONDS);
const fog = (age: number) => 1 - ease(...CLEARING, age);
/** The light once it is free, stretching out of sight. */
const freeLight = (age: number) => FREE_LIGHT * (1 - ease(...FADING, age)) ** 1.6;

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

// --- the light and the fog ---

/** The light is worked out for squares this wide, and smoothed when drawn. */
const CELL_PX = 4;
/** Squares worked out past either end, because smoothing reads its neighbors. */
const SPARE = 4;
/** How the light thins toward the top and bottom of the opening, in 200ths of its half height. */
const FALLOFF = Float32Array.from({ length: 261 }, (_, i) => Math.exp(-1.9 * (i / 200) ** 2) * (1 - ease(0.6, 1.3, i / 200)));
let cells: {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  image: ImageData;
  /** The view the squares hold, when nothing in it moves. */
  still: string;
  /** Where the light was last on the screen, and when. */
  from: number;
  seen: number;
} | null = null;

/** A flight can leave the fog in a single frame, so the light fades out behind it. */
const FADE_MS = 450;

function cellsOf(columns: number, rows: number) {
  if (cells?.image.width === columns && cells.image.height === rows) return cells;
  const canvas = document.createElement("canvas");
  canvas.width = columns;
  canvas.height = rows;
  const ctx = canvas.getContext("2d");
  return (cells = ctx && { canvas, ctx, image: ctx.createImageData(columns, rows), still: "", from: 0, seen: -Infinity });
}

function drawLight(
  ctx: CanvasRenderingContext2D,
  view: View,
  height: number,
  beginning: Beginning,
  ms: number,
  calm: boolean,
  clouds: number,
) {
  const { x: x0 } = beginning;
  const { width, secPerPx } = view;
  const end = Math.min(width, x0 + Math.max(GLOW_REACH, (GLOW_IS_GONE * YEAR_SECONDS) / secPerPx));
  const visible = end > 0 && x0 < width;
  // Without motion the whole line fades instead, and nothing may linger at the present.
  if (!visible && (calm || ms - (cells?.seen ?? -Infinity) > FADE_MS)) return;
  const reach = Math.ceil((height * OPEN_MOST * 1.55) / CELL_PX) * CELL_PX;
  const columns = Math.ceil(width / CELL_PX) + 1;
  const rows = (2 * reach) / CELL_PX;
  const field = cellsOf(columns, rows);
  if (!field) return;
  if (visible) {
    // Only fog moves by itself. Without it, the light is worked out once and rests.
    const moves = ageLog(Math.max(0, x0), x0, view) < CLEARING[1] + 2 * TORN;
    const still = moves ? "" : `${x0.toFixed(2)} ${secPerPx.toPrecision(6)} ${height}`;
    if (still === "" || still !== field.still) {
      fillCells(field.image, view, reach, end, beginning, calm ? 0 : ms / 1000, clouds);
      field.ctx.putImageData(field.image, 0, 0);
      field.still = still;
    }
    field.from = Math.max(0, x0);
    field.seen = ms;
  }
  ctx.save();
  ctx.globalAlpha = clamp(1 - (ms - field.seen) / FADE_MS);
  // Nothing exists before it, so the light ends on the exact px.
  ctx.beginPath();
  ctx.rect(field.from, height / 2 - reach, width - field.from, 2 * reach);
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(field.canvas, 0, height / 2 - reach, columns * CELL_PX, rows * CELL_PX);
  ctx.restore();
}

function fillCells(
  { data, width: columns, height: rows }: ImageData,
  view: View,
  reach: number,
  end: number,
  { x: x0, openAt }: Beginning,
  seconds: number,
  billows: number,
) {
  data.fill(0);
  const first = Math.max(0, Math.floor(x0 / CELL_PX) - SPARE);
  const last = Math.min(columns, Math.ceil(end / CELL_PX) + SPARE);
  const layers = cloudLayers(view);
  for (let column = first; column < last; column++) {
    const x = (column + 0.5) * CELL_PX;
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
    const open = openAt(x);

    for (let row = 0; row < rows; row++) {
      const y = (row + 0.5) * CELL_PX - reach;
      let out = Math.abs(y) / open;
      let strength = 0;
      if (out < 1.6) {
        let light = base;
        if (clouds > 0) {
          const cloud = clouds * cloudAt(layers, x - view.width / 2, y, seconds);
          const here = torn ? fog(age + TORN * cloud) : foggy;
          // Dark gaps can be deep. Bright billows stay dim enough to read a label over.
          const billow = 1 + CLOUDS * (cloud > 0 ? cloud * 0.6 : cloud);
          light = here * fogLight * billow + (1 - here) * free + 4 * here * (1 - here) * WALL_LIGHT;
          // The fog has no clean outline either.
          out *= 1 - 0.17 * here * cloud;
        }
        light += glow * (1 - light);
        if (out < 1.3) strength = light * FALLOFF[Math.floor(Math.max(0, out) * 200)];
      }
      const at = (row * columns + column) * 4;
      // A grain of half a step of strength, so the dim light shows no bands. None where there is no light.
      const grain = GRAIN[(row * 151 + column * 57) & 1023] * Math.min(1, strength * 60);
      data[at] = red;
      data[at + 1] = green;
      data[at + 2] = blue;
      data[at + 3] = strength * 255 + grain;
    }
  }
}

// --- clouds: one tile that repeats, laid over the fog at two sizes ---

const GRAIN = Float32Array.from({ length: 1024 }, (_, i) => ((i * 0.618034) % 1) - 0.5);

const DAY_SECONDS = 86_400;
const TILE = 256;
const CLOUD = makeClouds();

/** Soft billows in about -1 to 1, repeating at the edges. */
function makeClouds(): Float32Array {
  let seed = 20_261_227;
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  const tile = new Float32Array(TILE * TILE);
  for (let size = 6, weight = 1; size <= 96; size *= 2, weight *= 0.52) {
    const knots = Float32Array.from({ length: size * size }, () => random() * 2 - 1);
    const step = size / TILE;
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        // Bent by a slow wave, so the grid the knots stand on does not show.
        const u = x * step + 0.35 * Math.sin((y / TILE) * 4 * Math.PI);
        const v = y * step + 0.35 * Math.sin((x / TILE) * 6 * Math.PI);
        tile[y * TILE + x] += weight * blend(knots, size, u, v);
      }
    }
  }
  const mean = tile.reduce((sum, value) => sum + value, 0) / tile.length;
  return tile.map((value) => value - mean);
}

/** Between the four knots around a point, on a square grid that repeats. */
function blend(knots: Float32Array, size: number, u: number, v: number): number {
  const left = Math.floor(u);
  const top = Math.floor(v);
  const across = u - left;
  const down = v - top;
  const s = across * across * (3 - 2 * across);
  const t = down * down * (3 - 2 * down);
  const wrap = (n: number) => ((n % size) + size) % size;
  const [x0, x1, y0, y1] = [wrap(left), wrap(left + 1), wrap(top) * size, wrap(top + 1) * size];
  const upper = knots[y0 + x0] + (knots[y0 + x1] - knots[y0 + x0]) * s;
  const lower = knots[y1 + x0] + (knots[y1 + x1] - knots[y1 + x0]) * s;
  return upper + (lower - upper) * t;
}

interface Layer {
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
function cloudLayers(view: View): Layer[] {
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

function cloudAt(layers: readonly Layer[], x: number, y: number, seconds: number): number {
  let sum = 0;
  for (let i = 0; i < layers.length; i++) {
    const { scale, along, across, weight } = layers[i];
    const u = along + x * scale;
    const v = across + y * scale;
    // Two copies drifting past each other, so the fog churns and never slides.
    sum += weight * (tileAt(u + seconds * 0.9, v + seconds * 0.5) + tileAt(v - seconds * 0.8, u + 90 - seconds * 0.4));
  }
  return sum * 0.8;
}

/** Runs tens of thousands of times a frame, so it makes no objects. */
function tileAt(u: number, v: number): number {
  const left = Math.floor(u);
  const top = Math.floor(v);
  const s = u - left;
  const x0 = left & (TILE - 1);
  const x1 = (left + 1) & (TILE - 1);
  const y0 = (top & (TILE - 1)) * TILE;
  const y1 = ((top + 1) & (TILE - 1)) * TILE;
  const upper = CLOUD[y0 + x0] + (CLOUD[y0 + x1] - CLOUD[y0 + x0]) * s;
  const lower = CLOUD[y1 + x0] + (CLOUD[y1 + x1] - CLOUD[y1 + x0]) * s;
  return upper + (lower - upper) * (v - top);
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
