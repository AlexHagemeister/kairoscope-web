// Takes the place of src/app/app/line/light-cells.ts and first-stars.ts (build.mjs): writes the light at the beginning and its stars
// down as numbers, and a shader draws them (Kairoscope/Line/Light.swift, which reads exactly what is written here). They are apart
// from those of the line, so fog that stirs does not draw the line anew.

import { OPENS, type Beginning } from "@/app/app/line/beginning";
import { COMES_ON, roomFor, WITHIN } from "@/app/app/line/first-stars";
import { BRIGHT, CELL_PX, CLEARING, cloudLayers, CLOUDS, columnAt, createLight, DRIFT, OPEN_MOST, OUTLINE, reachOf, TILE, TORN, WALL_LIGHT } from "@/app/app/line/light";
import { BIG_BANG, YEAR_SECONDS, type View } from "@/core/time";

/** How many numbers there are before those of the columns, and for each column. The same in Light.swift. */
const HEAD = 48;
/** Where those of the stars begin. */
const STARS = 32;
const EACH = 12;

export const light = {
  out: new Float32Array(HEAD),
  /** Something about it changed since Swift last took it. */
  isNew: false,
  /** Swift took it, and has the squares that it was told to work out. */
  taken: false,
};
let next = createLight();
/** Those of the stars in this frame. None are in view while it is empty. */
let stars: number[] = [];
let isDrawn = false;

export function drawLight(_: unknown, view: View, height: number, beginning: Beginning, ms: number, calm: boolean, clouds: number) {
  isDrawn = true;
  stars = [];
  const shown = next(view, height, beginning, ms, calm);
  if (!shown) {
    light.isNew ||= light.out[0] > 0;
    light.out[0] = 0;
    // The stars may be there without it.
    light.out[4] = reachOf(height);
    // Swift may let go of the squares, so the next light begins anew.
    next = createLight();
    return;
  }
  const { columns, rows, reach, from, strength, fill } = shown;
  if (light.out.length !== HEAD + EACH * columns) light.out = new Float32Array(HEAD + EACH * columns);
  const { out } = light;
  if (light.taken) out[6] = 0;
  light.taken = false;
  if (!fill && out[0] === Math.fround(strength)) return;
  const before = calm && fill ? out.slice() : null;
  const wasNew = light.isNew;
  light.isNew = true;
  out.set([strength, from, columns, rows, reach, CELL_PX]);
  if (!fill) return;
  out[6] = 1;
  const seconds = calm ? 0 : ms / 1000;
  const [near, far] = cloudLayers(view);
  out.set([
    ...fill, view.width / 2, ...CLEARING, TORN, CLOUDS, BRIGHT, OUTLINE, WALL_LIGHT,
    near.scale, near.along, near.across, near.weight, far.scale, far.along, far.across, far.weight,
    // The tile repeats, and a phone may have been on for weeks: too long for a float.
    ...DRIFT.map((steps) => (seconds * steps) % TILE),
  ], 7);
  for (let column = fill[0]; column < fill[1]; column++) {
    const of = columnAt((column + 0.5) * CELL_PX, view, beginning, clouds);
    const at = HEAD + EACH * column;
    out[at] = of.red;
    out[at + 1] = of.green;
    out[at + 2] = of.blue;
    out[at + 3] = of.age;
    out[at + 4] = of.foggy;
    out[at + 5] = of.fogLight;
    out[at + 6] = of.free;
    out[at + 7] = of.base;
    out[at + 8] = of.glow;
    out[at + 9] = of.clouds;
    out[at + 10] = of.torn ? 1 : 0;
    out[at + 11] = of.open;
  }
  // Fog that does not stir is the same again, and there is nothing to do.
  if (!wasNew && before?.every((value, i) => i === 6 || value === out[i])) {
    light.isNew = false;
    out[6] = 0;
  }
}

/** The same for the stars. Where each of them is, and how strong, is for the shader to say: there are hundreds. */
export function drawFirstStars(_: unknown, view: View, height: number, beginning: Beginning) {
  const room = roomFor(view, beginning);
  if (room === null) return;
  // As two floats: zoomed in, one is off by thousands of px.
  const years = (view.center.day - BIG_BANG.day) * (86_400 / YEAR_SECONDS) + (view.center.sec - BIG_BANG.sec) / YEAR_SECONDS;
  const most = Math.fround(years);
  stars = [1, most, years - most, YEAR_SECONDS / view.secPerPx, room, beginning.x, height * OPEN_MOST, OPENS, COMES_ON, WITHIN, view.width];
}

/** After each frame: whether there is something new to draw. */
export function lightChanged(): boolean {
  if (isDrawn) {
    isDrawn = false;
    const { out } = light;
    if (stars.length === 0) stars = [0];
    if (stars.some((value, i) => out[STARS + i] !== Math.fround(value))) {
      out.set(stars, STARS);
      light.isNew = true;
    }
  }
  return light.isNew;
}
