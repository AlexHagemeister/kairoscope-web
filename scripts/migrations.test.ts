import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { findPgDump, saveBackup } from "./backup";
import { TARGETS, migrationUrl, parseTarget } from "./migration-target";

const DEV = "postgresql://user:hunter2@host.example/kairoscope_dev";
const PROD = "postgresql://user:hunter2@host.example/neondb";

describe("the migration target", () => {
  test("is named, never guessed", () => {
    expect(parseTarget("dev")).toBe(TARGETS.dev);
    expect(parseTarget("prod")).toBe(TARGETS.prod);
    for (const argument of [undefined, "", "production", "Prod", "toString"]) {
      expect(parseTarget(argument)).toBeNull();
    }
  });

  test("the package scripts name it", () => {
    const { scripts } = JSON.parse(readFileSync(path.join(import.meta.dir, "../package.json"), "utf8"));
    expect(scripts["db:migrate"]).toEndWith("migrate.ts dev");
    expect(scripts["db:migrate:prod"]).toEndWith("migrate.ts prod");
  });

  test("must be the database its file names", () => {
    expect(migrationUrl(TARGETS.dev, { DATABASE_URL_UNPOOLED: DEV })).toBe(DEV);
    expect(migrationUrl(TARGETS.prod, { DATABASE_URL_UNPOOLED: PROD })).toBe(PROD);
  });

  test("refuses the other database without showing the connection string", () => {
    for (const [target, url] of [[TARGETS.dev, PROD], [TARGETS.prod, DEV], [TARGETS.dev, "hunter2"]] as const) {
      const attempt = () => migrationUrl(target, { DATABASE_URL_UNPOOLED: url });
      expect(attempt).toThrow("Refusing");
      expect(attempt).not.toThrow("hunter2");
    }
    expect(() => migrationUrl(TARGETS.prod, { DATABASE_URL: PROD })).toThrow("has no DATABASE_URL_UNPOOLED");
  });
});

describe("the backup", () => {
  let root: string;
  let directory: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "kairoscope-backup-"));
    directory = path.join(root, "backups");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** A stand-in for pg_dump. */
  function fake(name: string, script: string) {
    const file = path.join(root, name);
    writeFileSync(file, `#!/bin/sh\n${script}\n`);
    chmodSync(file, 0o755);
    return file;
  }
  const save = (pgDump: string, day = 1) =>
    saveBackup({ url: PROD, directory, pgDump, now: new Date(Date.UTC(2026, 0, day)) });
  const mode = (file: string) => statSync(file).mode & 0o777;

  test("is readable only by its owner, even in a folder that was open", () => {
    mkdirSync(directory, { mode: 0o755 });
    const file = save(fake("ok", `printf '%s' "$PGHOST $PGDATABASE $# $PGPASSWORD"`));
    expect(mode(directory)).toBe(0o700);
    expect(mode(file)).toBe(0o600);
    // The password arrives in the environment, and is not an argument.
    expect(readFileSync(file, "utf8")).toBe("host.example neondb 2 hunter2");
  });

  test("keeps the newest five and leaves other files alone", () => {
    mkdirSync(directory);
    writeFileSync(path.join(directory, "notes.txt"), "mine");
    writeFileSync(path.join(directory, "neondb-old.dump"), "mine");
    const pgDump = fake("ok", "printf dump");
    const saved = [1, 2, 3, 4, 5, 6, 7].map((day) => path.basename(save(pgDump, day)));
    expect(readdirSync(directory).sort()).toEqual([...saved.slice(2), "neondb-old.dump", "notes.txt"].sort());
  });

  test.each([
    ["fails halfway", "printf half; exit 1"],
    ["writes nothing", "exit 0"],
  ])("throws, and loses no earlier dump, when pg_dump %s", (_, script) => {
    const good = fake("ok", "printf dump");
    for (const day of [1, 2, 3, 4, 5]) save(good, day);
    const before = readdirSync(directory);
    expect(() => save(fake("bad", script), 6)).toThrow("pg_dump");
    expect(readdirSync(directory)).toEqual(before);
  });

  test("throws when pg_dump cannot run at all", () => {
    expect(() => save(path.join(root, "missing"))).toThrow("pg_dump failed");
    expect(readdirSync(directory)).toEqual([]);
  });

  test("uses a pg_dump at least as new as the server", () => {
    const old = fake("old", "echo 'pg_dump (PostgreSQL) 17.10 (Homebrew)'");
    const current = fake("current", "echo 'pg_dump (PostgreSQL) 18.7 (Homebrew)'");
    const missing = path.join(root, "missing");
    expect(existsSync(missing)).toBe(false);
    expect(findPgDump(18, [missing, old, current])).toBe(current);
    expect(findPgDump(17, [missing, old, current])).toBe(old);
    expect(() => findPgDump(19, [missing, old, current])).toThrow("No pg_dump 19");
  });
});
