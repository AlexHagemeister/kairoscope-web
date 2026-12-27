import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const CORE_MESSAGE =
  "src/core is pure: it may import only from src/core, by relative path (CLAUDE.md architecture rule 2).";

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
]);
