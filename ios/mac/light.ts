// What mac/LightChecks.swift asks: one view of the beginning, as the web's own code fills its squares, and as the app's core says it
// to the shader.

import type {} from "../core/native";
import { drawFirstStars, drawLight, light, lightChanged } from "../core/light-cells";
import { beginningOf } from "@/app/app/line/beginning";
import { drawFirstStars as drawOnTheWeb, glimmer, SPARKS } from "@/app/app/line/first-stars";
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
  /**
   * The stars alone, with the brightest in the middle or the Big Bang at `x0`, and every circle that the web draws for them: where,
   * how large, how strong, and its color. At 1 year to a px one float cannot place them.
   */
  stars(x0: number | null, secPerPx: number, width: number, height: number) {
    const spark = SPARKS.reduce((best, one) => (glimmer(one) > glimmer(best) ? one : best));
    const view = { center: add(BIG_BANG, x0 === null ? spark.years * YEAR_SECONDS : (width / 2 - x0) * secPerPx), secPerPx, width };
    const beginning = beginningOf(view, height, "opening");
    drawLight(null, view, height, beginning, 0, false, 1);
    drawFirstStars(null, view, height, beginning);
    lightChanged();
    light.out[0] = 0;
    const circles: number[] = [];
    const ctx = {
      fillStyle: "", globalAlpha: 1, save() {}, restore() {}, beginPath() {}, fill() {},
      arc: (x: number, y: number, radius: number) => void circles.push(x, y, radius, ctx.globalAlpha, ...ctx.fillStyle.slice(4, -1).split(",").map(Number)),
    };
    drawOnTheWeb(ctx as unknown as CanvasRenderingContext2D, view, height, beginning);
    return [light.out, new Float64Array(circles)];
  },
});
