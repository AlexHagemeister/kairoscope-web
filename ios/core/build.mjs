// Bundles what JavaScriptCore runs in the app, and what the light at the beginning is drawn from: bun build.mjs <core.js>. Never committed.

import path from "node:path";
import { colorOf, glimmer, grainOf, SPARKS } from "../../src/app/app/line/first-stars.ts";
import { CLOUD, FALLOFF, GRAIN } from "../../src/app/app/line/light-cells.ts";

/** The line of the web, but for the light and the stars at its beginning, and its loading of photos: those are here already. */
const here = import.meta.dir;
const INSTEAD = { beginning: "beginning.ts", "first-stars": "first-stars.ts", "light-cells": "light-cells.ts", pictures: "no-pictures.ts" };
const result = await Bun.build({
  entrypoints: [path.join(here, "entry.ts")],
  format: "iife",
  target: "browser",
  minify: { syntax: true, whitespace: true },
  // There are no modules here, and no second thread: the line then prepares on this one.
  define: { "process.env.NODE_ENV": '"production"', "import.meta.url": '""' },
  plugins: [{
    name: "stand-ins",
    setup: ({ onResolve }) => void onResolve({ filter: /^\.\/(beginning|first-stars|light-cells|pictures)$/ }, ({ path: asked, importer }) =>
      (importer.includes("/src/app/app/line/") ? { path: path.join(here, INSTEAD[path.basename(asked)]) } : undefined)),
  }],
});
if (!result.success) throw new AggregateError(result.logs, "The core could not be bundled.");
await Bun.write(process.argv[2], await result.outputs[0].text());
/** For each grain: when its spark is, as two floats, how high in the opening, its order, how strong, where it is beside its spark, its radius, and its color. */
const grains = SPARKS.flatMap((spark) => spark.grains.flatMap(([right, down], i) => {
  const { radius, share } = grainOf(spark, i);
  const years = Math.fround(spark.years);
  return [years, spark.years - years, spark.height, spark.order, glimmer(spark) * share, right, down, radius, ...colorOf(spark).split(",").map((part) => part / 255), 0];
}));
// The clouds, how the light thins out, its grain, and the stars, one after another (Kairoscope/Line/Light.swift). Without a JIT the
// clouds alone would take most of a second.
await Bun.write(path.join(path.dirname(process.argv[2]), "light.bin"), new Float32Array([...CLOUD, ...FALLOFF, ...GRAIN, ...grains]));
