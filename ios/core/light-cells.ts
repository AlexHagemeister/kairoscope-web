// Takes the place of src/app/app/line/light-cells.ts (build.mjs): writes the light at the beginning down as numbers, and a shader
// draws it (Kairoscope/Line/Light.swift, which reads exactly what is written here). They are apart from those of the line, so
// fog that stirs does not draw the line anew.

import type { Beginning } from "@/app/app/line/beginning";
import { BRIGHT, CELL_PX, CLEARING, cloudLayers, CLOUDS, columnAt, createLight, DRIFT, OUTLINE, TILE, TORN, WALL_LIGHT } from "@/app/app/line/light";
import type { View } from "@/core/time";

/** How many numbers there are before those of the columns, and for each column. The same in Light.swift. */
const HEAD = 32;
const EACH = 12;

export const light = {
  out: new Float32Array(HEAD),
  /** Something about it changed since Swift last took it. */
  isNew: false,
  /** Swift took it, and has the squares that it was told to work out. */
  taken: false,
};
let next = createLight();

export function drawLight(_: unknown, view: View, height: number, beginning: Beginning, ms: number, calm: boolean, clouds: number) {
  const shown = next(view, height, beginning, ms, calm);
  if (!shown) {
    light.isNew ||= light.out[0] > 0;
    light.out[0] = 0;
    // Swift lets go of everything then, so the next one begins anew.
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
