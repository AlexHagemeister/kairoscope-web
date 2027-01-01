// A real Postgres for `bun test`, in memory and inside the test process
// (PGlite), with the migrations in drizzle/ applied. It takes no URL and reads
// no environment, so it cannot reach a real database. Tests only: PGlite is a
// development dependency, and a lint rule refuses importing this elsewhere.
//
// It is one connection, so it cannot show two statements racing.

import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { types, type NeonQueryFunction } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "./client";
import * as schema from "./schema";

export const migrationsFolder = fileURLToPath(new URL("../../../drizzle", import.meta.url));

/** Applies every migration in a folder that this database does not have yet, as scripts/migrate.ts does. */
export const migrateTest = (pg: PGlite, folder = migrationsFolder) =>
  migrate(drizzlePglite({ client: pg }), { migrationsFolder: folder });

/** The app's way to this database. */
export async function connectTest(pg: PGlite): Promise<Db> {
  // The app's own Drizzle driver and Neon's own reading of each column type, so
  // a row looks as it does in production. Only the trip to the server is swapped.
  const oids = (await pg.query<{ oid: number }>("select oid::int as oid from pg_type")).rows;
  const parsers = Object.fromEntries(
    oids.map(({ oid }) => [oid, (value: string) => types.getTypeParser(oid)(value)]),
  );
  // Like Neon's, a query runs when it is awaited or handed to a transaction, and not before.
  const client = {
    query(text: string, params: unknown[], { arrayMode }: { arrayMode: boolean }) {
      const run = async (on: Pick<PGlite, "query">) => {
        const result = await on.query(text, params, { rowMode: arrayMode ? "array" : "object", parsers });
        return { ...result, rowCount: result.affectedRows };
      };
      const then: Promise<unknown>["then"] = (done, failed) => run(pg).then(done, failed);
      return { run, then };
    },
    transaction: (queries: { run: (on: Pick<PGlite, "query">) => Promise<unknown> }[]) =>
      pg.transaction(async (tx) => {
        const results = [];
        for (const query of queries) results.push(await query.run(tx as Pick<PGlite, "query">));
        return results;
      }),
  };
  return drizzle({ client: client as unknown as NeonQueryFunction<false, false>, schema });
}

async function start() {
  const pg = await PGlite.create();
  await migrateTest(pg);
  const db = await connectTest(pg);

  const tables = await pg.query<{ name: string }>(
    "select quote_ident(tablename) as name from pg_tables where schemaname = 'public'",
  );
  const truncate = `truncate ${tables.rows.map((table) => table.name).join(", ")} cascade`;
  return { db, empty: () => pg.exec(truncate) };
}

let started: ReturnType<typeof start> | undefined;

/** The test database with every table empty. The first call starts it, which takes a moment. */
export async function emptyDatabase(): Promise<Db> {
  started ??= start();
  const { db, empty } = await started;
  await empty();
  return db;
}
