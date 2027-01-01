// Bundles what JavaScriptCore runs in the app: bun build.mjs <where to>. Never committed.

import path from "node:path";

/** The line of the web, but for its light at the beginning, and its loading of photos: those are here already. */
const here = import.meta.dir;
const result = await Bun.build({
  entrypoints: [path.join(here, "entry.ts")],
  format: "iife",
  target: "browser",
  minify: { syntax: true, whitespace: true },
  // There are no modules here, and no second thread: the line then prepares on this one.
  define: { "process.env.NODE_ENV": '"production"', "import.meta.url": '""' },
  plugins: [{
    name: "stand-ins",
    setup: ({ onResolve }) => void onResolve({ filter: /^\.\/(beginning|pictures)$/ }, ({ path: asked, importer }) =>
      (importer.includes("/src/app/app/line/") ? { path: path.join(here, `no-${path.basename(asked)}.ts`) } : undefined)),
  }],
});
if (!result.success) throw new AggregateError(result.logs, "The core could not be bundled.");
await Bun.write(process.argv[2], await result.outputs[0].text());
