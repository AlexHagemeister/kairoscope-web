// Bundles what JavaScriptCore runs in the app, and what the light at the beginning is drawn from: bun build.mjs <core.js>. Never committed.

import path from "node:path";
import { CLOUD, FALLOFF, GRAIN } from "../../src/app/app/line/light-cells.ts";

/** The line of the web, but for the squares of its light at the beginning, and its loading of photos: those are here already. */
const here = import.meta.dir;
const INSTEAD = { beginning: "beginning.ts", "light-cells": "light-cells.ts", pictures: "no-pictures.ts" };
const result = await Bun.build({
  entrypoints: [path.join(here, "entry.ts")],
  format: "iife",
  target: "browser",
  minify: { syntax: true, whitespace: true },
  // There are no modules here, and no second thread: the line then prepares on this one.
  define: { "process.env.NODE_ENV": '"production"', "import.meta.url": '""' },
  plugins: [{
    name: "stand-ins",
    setup: ({ onResolve }) => void onResolve({ filter: /^\.\/(beginning|light-cells|pictures)$/ }, ({ path: asked, importer }) =>
      (importer.includes("/src/app/app/line/") ? { path: path.join(here, INSTEAD[path.basename(asked)]) } : undefined)),
  }],
});
if (!result.success) throw new AggregateError(result.logs, "The core could not be bundled.");
await Bun.write(process.argv[2], await result.outputs[0].text());
// The clouds, how the light thins out, and its grain, one after another (Kairoscope/Line/Light.swift). Without a JIT the clouds
// alone would take most of a second.
await Bun.write(path.join(path.dirname(process.argv[2]), "light.bin"), new Float32Array([...CLOUD, ...FALLOFF, ...GRAIN]));
