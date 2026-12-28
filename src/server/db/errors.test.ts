import { expect, test } from "bun:test";
import { databaseReason, withoutValues } from "./errors";

const failed = (cause?: Error) => new Error("Failed query: insert ...\nparams: my private words", { cause });
const postgres = (code: string, message: string, more = {}) => Object.assign(new Error(message), { code, ...more });

test("gives the reason and never a value", async () => {
  const cases: [unknown, string][] = [
    [failed(postgres("42P07", 'relation "users" already exists')), 'Postgres 42P07 relation "users" already exists'],
    [failed(postgres("23505", "my private words", { constraint: "users_email_unique" })), "Postgres 23505 users_email_unique"],
    [failed(postgres("22P02", 'invalid input: "my private words"')), "Postgres 22P02"],
    [failed(new Error("Error connecting to database: fetch failed")), "Error connecting to database: fetch failed"],
    [{ type: "error", message: "WebSocket failed" }, "WebSocket failed"],
    [failed(), "unknown reason"],
    ["my private words", "unknown reason"],
  ];
  for (const [error, reason] of cases) {
    expect(databaseReason(error)).toBe(reason);
    const thrown = await withoutValues(() => Promise.reject(error)).catch((e: Error) => e);
    expect(Bun.inspect(thrown)).not.toContain("params:");
    expect((thrown as Error).message).toBe(`Database query failed: ${reason}`);
  }
});
