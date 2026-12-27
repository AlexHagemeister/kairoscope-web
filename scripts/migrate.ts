// Applies the migrations in drizzle/ to one named database.
//
//   bun run db:migrate        development, from .env.development.local
//   bun run db:migrate:prod   PRODUCTION, from .env.production.local, after
//                             saving a dump in ~/kairoscope-backups
//
// The connection string comes only from the target's own file, never from the
// environment, which may hold another database's.

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { databaseReason } from "@/server/db/errors";
import { findPgDump, saveBackup } from "./backup";
import { TARGETS, migrationUrl, parseTarget } from "./migration-target";

const migrationsFolder = path.join(import.meta.dirname, "../drizzle");

async function main() {
  const target = parseTarget(process.argv[2]);
  if (!target) throw new Error("Usage: bun --no-env-file scripts/migrate.ts <dev|prod>");
  const envFile = path.join(import.meta.dirname, "..", target.envFile);
  if (!existsSync(envFile)) throw new Error(`Missing ${target.envFile}. See .env.example.`);
  const url = migrationUrl(target, parseEnv(readFileSync(envFile, "utf8")));
  console.log(`Target: ${target.label}, database ${target.database}`);

  const pool = new Pool({ connectionString: url, max: 1 });
  pool.on("error", () => console.error("The database connection dropped."));
  try {
    // The URL named the right database. Ask the database itself too.
    const { rows } = await pool.query<{ name: string; version: number }>(
      "select current_database() as name, current_setting('server_version_num')::int as version",
    );
    if (rows[0].name !== target.database) throw new Error("Refusing: connected to another database.");

    const waiting = await pending(pool);
    if (waiting.length === 0) return console.log("Nothing to apply.");

    if (target === TARGETS.prod) {
      const pgDump = findPgDump(Math.floor(rows[0].version / 10_000));
      const directory = path.join(homedir(), "kairoscope-backups");
      console.log(`Saved ${saveBackup({ url, directory, pgDump })}`);
    }

    // One transaction: all of them or none.
    await migrate(drizzle({ client: pool }), { migrationsFolder });

    // Drizzle skips a migration that is older than the last one applied, which
    // two branches can produce, and says nothing.
    const skipped = await pending(pool);
    if (skipped.length > 0) {
      throw new Error(`NOT applied: ${skipped.join(", ")}. Generate it again so it comes last.`);
    }
    console.log(`Applied ${waiting.join(", ")} at ${new Date().toISOString()}`);
  } finally {
    await pool.end();
  }
}

/** File names of the migrations this database does not have yet. */
async function pending(pool: Pool): Promise<string[]> {
  const journal = JSON.parse(
    readFileSync(path.join(migrationsFolder, "meta/_journal.json"), "utf8"),
  ) as { entries: { tag: string }[] };
  const files = readMigrationFiles({ migrationsFolder });
  const table = await pool.query("select to_regclass('drizzle.__drizzle_migrations') as name");
  const applied = table.rows[0].name
    ? (await pool.query<{ hash: string }>("select hash from drizzle.__drizzle_migrations")).rows
    : [];
  const hashes = new Set(applied.map((row) => row.hash));
  return journal.entries
    .filter((_, index) => !hashes.has(files[index].hash))
    .map((entry) => `${entry.tag}.sql`);
}

try {
  await main();
} catch (error) {
  // Never the whole error, which can hold the connection string or a row.
  console.error(`Not migrated. ${databaseReason(error)}`);
  process.exit(1);
}
