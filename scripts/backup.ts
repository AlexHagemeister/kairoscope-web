// Saves a dump of a database with pg_dump. It never prints what is in one, or
// anything pg_dump says, since that could name rows or the connection.
// A dump does not hold photo files.

import { spawnSync } from "node:child_process";
import {
  accessSync, chmodSync, closeSync, constants, mkdirSync, openSync, readdirSync, renameSync,
  rmSync, statSync,
} from "node:fs";
import path from "node:path";

export const KEEP = 5;

const PG_DUMP_PLACES = [
  "/opt/homebrew/opt/postgresql@18/bin/pg_dump",
  "/opt/homebrew/opt/libpq/bin/pg_dump",
  "/opt/homebrew/opt/postgresql@17/bin/pg_dump",
];

/** pg_dump refuses a server newer than itself, so find one that is new enough. */
export function findPgDump(serverMajor: number, places = PG_DUMP_PLACES): string {
  for (const place of places) {
    try {
      accessSync(place, constants.X_OK);
    } catch {
      continue;
    }
    const { stdout } = spawnSync(place, ["--version"], { encoding: "utf8" });
    const major = Number(/\b(\d+)(\.|\s|$)/.exec(stdout ?? "")?.[1]);
    if (major >= serverMajor) return place;
  }
  throw new Error(
    `No pg_dump ${serverMajor} or newer. Install it with: brew install postgresql@${serverMajor}`,
  );
}

export interface Backup {
  url: string;
  directory: string;
  pgDump: string;
  now?: Date;
}

/** Writes one dump, then deletes all but the newest five. Throws, leaving no file, if it fails. */
export function saveBackup({ url, directory, pgDump, now = new Date() }: Backup): string {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);

  const { hostname, port, username, password, pathname } = new URL(url);
  const database = decodeURIComponent(pathname.slice(1));
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  const file = path.join(directory, `${database}-${stamp}.dump`);
  const partial = `${file}.partial`;

  try {
    // Opened here so it is private from its first byte. "wx" never reuses a file.
    const out = openSync(partial, "wx", 0o600);
    let status: number | null;
    try {
      ({ status } = spawnSync(pgDump, ["--format=custom", "--no-password"], {
        // The environment and not the arguments, which other programs can see.
        env: {
          PATH: process.env.PATH,
          PGHOST: hostname,
          PGPORT: port || "5432",
          PGUSER: decodeURIComponent(username),
          PGPASSWORD: decodeURIComponent(password),
          PGDATABASE: database,
          PGSSLMODE: "verify-full",
          PGSSLROOTCERT: "system",
          PGCONNECT_TIMEOUT: "20",
        } as unknown as NodeJS.ProcessEnv, // Next's types want NODE_ENV on every environment.
        stdio: ["ignore", out, "ignore"],
      }));
    } finally {
      closeSync(out);
    }
    if (status !== 0) throw new Error(`pg_dump failed (exit ${status ?? "none"})`);
    if (statSync(partial).size === 0) throw new Error("pg_dump wrote nothing");
    renameSync(partial, file);
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }

  // Names hold the time, so they sort by age. Nothing else in the folder is touched.
  const mine = readdirSync(directory)
    .filter((name) => name.startsWith(`${database}-`) && /-\d{4}-\d\d-\d\dT[\d-]+Z\.dump$/.test(name))
    .sort();
  for (const name of mine.slice(0, -KEEP)) rmSync(path.join(directory, name));
  return file;
}
