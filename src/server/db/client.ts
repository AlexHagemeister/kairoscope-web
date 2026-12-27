// The database client. Lazy: importing this opens nothing and reads no
// environment variable, so the build needs no database.
//
// It uses Neon's HTTP driver, one HTTPS request per query, which suits
// short-lived functions. That driver has no interactive transactions.

import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";
import { databaseRefusal } from "./target";

export type Db = NeonHttpDatabase<typeof schema>;

let db: Db | undefined;

export function getDb(): Db {
  if (!db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    const refusal = databaseRefusal(url, process.env.VERCEL_ENV);
    if (refusal) throw new Error(refusal);
    db = drizzle({ client: neon(url), schema });
  }
  return db;
}
