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

const screen = "src/app/app/example.tsx";

test.each([
  `import { getDb } from "@/server/db/client";`,
  `import "../../server/prototype";`,
  `export * from "@/server/prototype";`,
  `void import("@/server/prototype");`,
  `import { sql } from "drizzle-orm";`,
  `import { neon } from "@neondatabase/serverless";`,
  `import { betterAuth } from "better-auth";`,
  `import { createAuthClient } from "better-auth/react";`,
  `void import("drizzle-orm/neon-http");`,
  `import { GET } from "../route";`,
  `import Layout from "../layout";`,
  `import Layout from "@/app/layout";`,
  "void import(`@/server/db/client`);",
  `import "../../../scripts/backup";`,
])("a screen may not contain %s", async (code) => {
  // With and without the directive: a plain file a client component imports is browser code too.
  expect(await boundaryErrors(screen, code)).not.toBeEmpty();
  expect(await boundaryErrors(screen, `"use client";\n${code}`)).not.toBeEmpty();
});

test("a screen may import core, other screens, and React", async () => {
  const code = `"use client";\nimport "react"; import "@/core/time"; import "@/core/layout"; import "./page.module.css";`;
  expect(await boundaryErrors(screen, code)).toEqual([]);
});

test("a route may import src/server, unless it is a client component", async () => {
  const code = `import { readPrototype } from "@/server/prototype";`;
  const file = "src/app/api/example/route.ts";
  expect(await boundaryErrors(file, code)).toEqual([]);
  expect(await boundaryErrors(file, `"use client";\n${code}`)).not.toBeEmpty();
  expect(await boundaryErrors(file, `"use client";\nimport "../../server/prototype";`)).not.toBeEmpty();
  expect(await boundaryErrors(file, `import "drizzle-orm";`)).not.toBeEmpty();
});

test.each(["src/app/app/page.tsx", "src/app/layout.tsx"])("%s may not read entries around the API", async (file) => {
  for (const code of [
    `import { changesSince } from "@/server/entries/store";`,
    `import { getDb } from "@/server/db/client";`,
    `import "${file.includes("app/app") ? "../../" : "../"}server/entries/store";`,
    `void import("@/server/entries/store");`,
  ]) {
    expect(await boundaryErrors(file, code)).not.toBeEmpty();
    expect(await boundaryErrors(file, `"use client";\n${code}`)).not.toBeEmpty();
  }
});

test("only tests may import the in-memory database", async () => {
  const code = `import { emptyDatabase } from "@/server/db/test-database";`;
  expect(await boundaryErrors("src/server/example.ts", code)).not.toBeEmpty();
  expect(await boundaryErrors("src/server/example.test.ts", code)).toEqual([]);
});
