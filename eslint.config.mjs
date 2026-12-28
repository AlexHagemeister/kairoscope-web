import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const CORE_MESSAGE =
  "src/core is pure: it may import only from src/core, by relative path (CLAUDE.md architecture rule 2).";

const SCREEN_MESSAGE =
  "Browser code must not reach the server or the database. Only a route file may import src/server, and it may not be a client component. Screens, pages and layouts included, go through the API, which checks who is asking.";
const DATABASE_MESSAGE = "Only src/server talks to the database or the auth library.";
const DATABASE_PACKAGES =
  "^(@neondatabase|drizzle-orm|drizzle-kit|better-auth|@better-auth|@electric-sql|pg|postgres)(/|$)";
// The API. Nothing imports a route file, so what it imports cannot end up in the
// browser. Pages and layouts run on the server too, but one that read entries
// there would go around the check of who is asking.
const SERVER_ENTRIES = ["src/app/**/route.{ts,tsx}"];
const TESTS = ["**/*.test.{ts,tsx}"];

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // Agent worktrees live under .claude/ and carry their own copies and builds.
  globalIgnores([".next/**", "next-env.d.ts", ".claude/**"]),

  // The layers. src/core is pure and imports nothing but itself, so a native
  // app can use it as it is. src/server holds what needs Node, the database, or
  // storage. src/app is Next.js: screens and API routes. Imports go one way,
  // app to server to core. Keep these blocks last so nothing overrides them.
  {
    files: ["src/core/**"],
    rules: {
      // No packages, no Node modules, no @/ alias. Tests may use bun:test.
      "no-restricted-imports": [
        "error",
        { patterns: [{ regex: "^(?!\\.{1,2}/|bun:test$)", message: CORE_MESSAGE }] },
      ],
      // The rule above does not see import(), as code or as a type, or JSX, which
      // compiles to an import of React. Core has no use for any of them.
      "no-restricted-syntax": [
        "error",
        { selector: "ImportExpression, TSImportType, JSXElement, JSXFragment", message: CORE_MESSAGE },
      ],
      // A reference comment would bring back the browser or Node types that
      // tsconfig.core.json leaves out.
      "@typescript-eslint/triple-slash-reference": [
        "error",
        { lib: "never", path: "never", types: "never" },
      ],
      // Relative paths that climb out of src/core.
      "import/no-restricted-paths": [
        "error",
        { zones: [{ target: "./src/core", from: "./", except: ["./src/core"], message: CORE_MESSAGE }] },
      ],
    },
  },
  {
    files: ["src/server/**"],
    rules: {
      "import/no-restricted-paths": [
        "error",
        {
          zones: [
            {
              target: "./src/server",
              from: "./src/app",
              message: "src/server must not import from src/app (CLAUDE.md architecture rule 2).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**"],
    ignores: ["src/core/**", "src/server/**", ...TESTS],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { regex: DATABASE_PACKAGES, message: DATABASE_MESSAGE },
            // Route files are safe only while nothing imports them.
            // src/core/layout only shares the name.
            { regex: "(?<!^@/core)/(route|page|layout)$", message: SCREEN_MESSAGE },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: `ImportExpression[source.value=/${DATABASE_PACKAGES.replaceAll("/", "\\u002F")}/]`,
          message: DATABASE_MESSAGE,
        },
        {
          selector: "ImportExpression[source.type!='Literal']",
          message: "Name the module in plain quotes, so these rules can read it.",
        },
        {
          selector:
            "Program:has(> ExpressionStatement[directive='use client']) :matches(ImportDeclaration, ImportExpression, ExportNamedDeclaration, ExportAllDeclaration)[source.value=/(^@|\\.)\\u002Fserver(\\u002F|$)/]",
          message: SCREEN_MESSAGE,
        },
      ],
    },
  },
  {
    files: ["src/**"],
    ignores: ["src/core/**", "src/server/**", ...SERVER_ENTRIES, ...TESTS],
    rules: {
      "import/no-restricted-paths": [
        "error",
        { zones: [{ target: "./src", from: ["./src/server", "./scripts"], message: SCREEN_MESSAGE }] },
      ],
    },
  },
  {
    files: SERVER_ENTRIES,
    rules: {
      "import/no-restricted-paths": [
        "error",
        { zones: [{ target: "./src", from: "./scripts", message: "The app does not run scripts." }] },
      ],
    },
  },
  {
    files: ["src/server/**", "scripts/**"],
    ignores: TESTS,
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ regex: "/test-database$", message: "The in-memory database is for tests only." }] },
      ],
    },
  },
]);
