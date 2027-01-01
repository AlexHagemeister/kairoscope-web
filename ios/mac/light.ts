// What mac/LightChecks.swift asks: one view of the beginning, as the web's own code fills its squares, and as the app's core says it
// to the shader.

import type {} from "../core/native";
import { drawFirstStars, drawLight, light, lightChanged } from "../core/light-cells";
import { beginningOf } from "@/app/app/line/beginning";
import { glimmer, SPARKS } from "@/app/app/line/first-stars";
import { createLight } from "@/app/app/line/light";
import { fillCells } from "@/app/app/line/light-cells";
import { add, BIG_BANG, YEAR_SECONDS } from "@/core/time";

Object.assign(globalThis, {
  /** `x0` is where the Big Bang is. */
  squares(x0: number, secPerPx: number, width: number, height: number, ms: number, clouds: number) {
    const view = { center: add(BIG_BANG, (width / 2 - x0) * secPerPx), secPerPx, width };
    const beginning = beginningOf(view, height, "opening");
    drawLight(null, view, height, beginning, ms, false, clouds);
    const shown = createLight()(view, height, beginning, ms, false)!;
    const data = new Uint8ClampedArray(shown.columns * shown.rows * 4);
    fillCells({ data, width: shown.columns, height: shown.rows } as ImageData, view, shown.reach, shown.fill!, beginning, ms / 1000, clouds);
    light.taken = true;
    return [light.out, data];
  },
  /** The brightest star in the middle, and where it is down from the line: 1 year to a px is so close that one float cannot place it. */
  star(secPerPx: number, width: number, height: number) {
    const spark = SPARKS.reduce((best, one) => (glimmer(one) > glimmer(best) ? one : best));
    const view = { center: add(BIG_BANG, spark.years * YEAR_SECONDS), secPerPx, width };
    const beginning = beginningOf(view, height, "opening");
    drawLight(null, view, height, beginning, 0, false, 1);
    drawFirstStars(null, view, height, beginning);
    lightChanged();
    return [light.out, spark.height * beginning.openAt(width / 2) * 0.9];
  },
});
