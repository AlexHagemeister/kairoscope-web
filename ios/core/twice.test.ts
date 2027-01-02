// The light at the beginning is written twice: in TypeScript for the web, and in a shader for the iPhone app, which cannot run the
// web's code. Only a Mac can hold the two side by side (ios/mac/check.sh), and CI has none. So this fails when either changes.

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

/** What check.sh last found equal. */
const HELD = "7d521db0c60b2dda";

const root = path.join(import.meta.dir, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
/** What stands between the two, both of which have to be there. */
function part(file: string, from: string, to: string): string {
  const text = read(file);
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  if (start < 0 || end < 0) throw new Error(`${file} has no "${from}" any more, or no end to it. Say here what stands in its place.`);
  return text.slice(start, end);
}
/** Without comments and spaces, which change nothing. */
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "").replace(/\s+/g, "");

test("the web's light and the phone's shader are the two that were held side by side", () => {
  const all = [
    // The squares, the clouds' tile, how the light thins out, its grain, and the stars.
    read("src/app/app/line/light-cells.ts"),
    read("src/app/app/line/first-stars.ts"),
    // How things are eased, the fog, and how time opens, which the shader has as well.
    part("src/app/app/line/light.ts", "export const clamp", "export const logs"),
    part("src/app/app/line/light.ts", "export const fog", "\n"),
    part("src/app/app/line/light.ts", "export const TILE", "\n"),
    part("src/app/app/line/beginning.ts", "openAt: (x) =>", "\n"),
    // Which number stands where.
    read("ios/core/light-cells.ts"),
    part("ios/core/build.mjs", "const grains", "\n}));"),
    part("ios/Kairoscope/Line/Light.swift", "func draw(", "private static let shader"),
    part("ios/Kairoscope/Line/Light.swift", "private static let shader", '\n    """\n}'),
  ];
  const now = createHash("sha256").update(all.map(bare).join("\n")).digest("hex").slice(0, 16);
  if (now !== HELD) {
    throw new Error(`The light at the beginning changed, on the web or in the iPhone app (ios/Kairoscope/Line/Light.swift). Change the other one too. `
      + `Then run ios/mac/check.sh <folder> on a Mac. Once it says "All well.", write ${now} into HELD in ios/core/twice.test.ts.`);
  }
  expect(now).toBe(HELD);
});
