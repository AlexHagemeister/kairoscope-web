import { defineConfig } from "drizzle-kit";

// Generation only: `bun run db:generate` compares src/server/db/schema.ts with
// the snapshots in drizzle/ and needs no database. scripts/migrate.ts applies.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  strict: true,
  verbose: true,
});
