// Draws the light at the beginning on a canvas: small squares that are worked out one by one, and smoothed as they are drawn.
// The iPhone app has a shader in its place (ios/Kairoscope/Line/Light.swift), which does the same for each square. What is worked
// out once at the start, it has from here (ios/core/build.mjs).

import type { View } from "@/core/time";
import type { Beginning } from "./beginning";
import {
  BRIGHT, CELL_PX, cloudLayers, CLOUDS, columnAt, createLight, DRIFT, ease, fog, OUTLINE, TILE, TORN, WALL_LIGHT, type Layer,
} from "./light";

/** How the light thins toward the top and bottom of the opening, in 200ths of its half height. */
export const FALLOFF = Float32Array.from({ length: 261 }, (_, i) => Math.exp(-1.9 * (i / 200) ** 2) * (1 - ease(0.6, 1.3, i / 200)));
let cells: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; image: ImageData } | null = null;
const next = createLight();

function cellsOf(columns: number, rows: number) {
  if (cells?.image.width === columns && cells.image.height === rows) return cells;
  const canvas = document.createElement("canvas");
  canvas.width = columns;
  canvas.height = rows;
  const ctx = canvas.getContext("2d");
  return (cells = ctx && { canvas, ctx, image: ctx.createImageData(columns, rows) });
}

export function drawLight(
  ctx: CanvasRenderingContext2D,
  view: View,
  height: number,
  beginning: Beginning,
  ms: number,
  calm: boolean,
  clouds: number,
) {
  const light = next(view, height, beginning, ms, calm);
  const field = light && cellsOf(light.columns, light.rows);
  if (!field) return;
  const { columns, rows, reach, from, strength, fill } = light;
  if (fill) {
    fillCells(field.image, view, reach, fill, beginning, calm ? 0 : ms / 1000, clouds);
    field.ctx.putImageData(field.image, 0, 0);
  }
  ctx.save();
  ctx.globalAlpha = strength;
  ctx.beginPath();
  ctx.rect(from, height / 2 - reach, view.width - from, 2 * reach);
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(field.canvas, 0, height / 2 - reach, columns * CELL_PX, rows * CELL_PX);
  ctx.restore();
}

/** `billows` is how much the fog billows, 0 to 1. */
export function fillCells(
  { data, width: columns, height: rows }: ImageData,
  view: View,
  reach: number,
  [first, last]: readonly [number, number],
  beginning: Beginning,
  seconds: number,
  billows: number,
) {
  data.fill(0);
  const layers = cloudLayers(view);
  for (let column = first; column < last; column++) {
    const x = (column + 0.5) * CELL_PX;
    const { red, green, blue, age, foggy, fogLight, free, base, glow, clouds, torn, open } = columnAt(x, view, beginning, billows);
    for (let row = 0; row < rows; row++) {
      const y = (row + 0.5) * CELL_PX - reach;
      let out = Math.abs(y) / open;
      let strength = 0;
      if (out < 1.6) {
        let light = base;
        if (clouds > 0) {
          const cloud = clouds * cloudAt(layers, x - view.width / 2, y, seconds);
          const here = torn ? fog(age + TORN * cloud) : foggy;
          const billow = 1 + CLOUDS * (cloud > 0 ? cloud * BRIGHT : cloud);
          light = here * fogLight * billow + (1 - here) * free + 4 * here * (1 - here) * WALL_LIGHT;
          out *= 1 - OUTLINE * here * cloud;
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

/** The same uneven row of numbers over and over, -0.5 to 0.5. */
export const GRAIN = Float32Array.from({ length: 1024 }, (_, i) => ((i * 0.618034) % 1) - 0.5);

export const CLOUD = makeClouds();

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

function cloudAt(layers: readonly Layer[], x: number, y: number, seconds: number): number {
  let sum = 0;
  for (let i = 0; i < layers.length; i++) {
    const { scale, along, across, weight } = layers[i];
    const u = along + x * scale;
    const v = across + y * scale;
    sum += weight * (tileAt(u + seconds * DRIFT[0], v + seconds * DRIFT[1]) + tileAt(v + seconds * DRIFT[2], u + 90 + seconds * DRIFT[3]));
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
