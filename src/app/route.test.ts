import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { GET } from "./route";

const source = readFileSync(join(import.meta.dir, "../../index.html"));

test("/ is the prototype, byte for byte", async () => {
  const response = await GET();
  expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(source.equals(Buffer.from(await response.arrayBuffer()))).toBe(true);
});

// index.html is outside typecheck, lint, and the build, so a typo in it would
// otherwise reach the live site.
test("the prototype's scripts parse", () => {
  const scripts = [...source.toString("utf8").matchAll(/<script>([\s\S]*?)<\/script>/g)];
  expect(scripts.length).toBeGreaterThan(0);
  for (const [, code] of scripts) new vm.Script(code);
});
