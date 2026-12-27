import { expect, test } from "bun:test";
import { ESLint } from "eslint";

// Proves the import rules in eslint.config.mjs catch what they are there to catch.
const eslint = new ESLint({ cwd: import.meta.dir });

async function boundaryErrors(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .map((message) => message.ruleId)
    .filter((rule) => rule && /no-restricted-|no-require-imports|triple-slash/.test(rule));
}

test.each([
  `import "react";`,
  `import "next/server";`,
  `import "node:fs";`,
  `import "drizzle-orm";`,
  `import "@/server/prototype";`,
  `import "../server/prototype";`,
  `import "../app/layout";`,
  `export * from "../server/prototype";`,
  `void import("../server/prototype");`,
  `require("react");`,
  `export type Node = import("react").ReactNode;`,
  `/// <reference lib="dom" />`,
  `/// <reference types="node" />`,
])("src/core may not contain %s", async (code) => {
  expect(await boundaryErrors("src/core/example.ts", code)).not.toBeEmpty();
});

test("src/core may not contain JSX", async () => {
  expect(await boundaryErrors("src/core/example.tsx", `export const a = <p />;`)).not.toBeEmpty();
  expect(await boundaryErrors("src/core/example.tsx", `export const a = <></>;`)).not.toBeEmpty();
});

test("src/core may import from itself, and its tests may use bun:test", async () => {
  expect(await boundaryErrors("src/core/time/example.ts", `import "./tick"; import "../zoom";`)).toEqual([]);
  expect(await boundaryErrors("src/core/example.test.ts", `import "bun:test";`)).toEqual([]);
});

test("src/server may not import from src/app", async () => {
  expect(await boundaryErrors("src/server/example.ts", `import "@/app/layout";`)).not.toBeEmpty();
  expect(await boundaryErrors("src/server/example.ts", `import "node:fs";`)).toEqual([]);
});
