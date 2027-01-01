import { afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { ENTRY_PROBLEMS, MAX_NAME_LENGTH, MAX_WORDS_LENGTH, type Entry } from "@/core/entry";
import { PHOTO_PROBLEMS } from "@/core/photo";
import type { EntryTiming } from "@/core/time";
import { API_ERRORS } from "@/server/api";
import type { Db } from "@/server/db/client";
import { changeCounters, entries, users } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { testBucket } from "@/server/photos/test-files";
import { handleChanges, handleDelete, handleSave } from "./handler";
import { PAGE_BYTES, PAGE_ROWS } from "./store";

const ORIGIN = "https://kairoscope.test";
const ID = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11";
const OTHER_ID = "7f0c1d8e-93f7-4a7b-8f41-1c4a5b6d7e8f";
const timing = { start: { v: 1, from: { year: 2009, month: 6 }, about: true }, end: null } satisfies EntryTiming;
const rain = { name: "Rain", timing };

let db: Db;
let errors: ReturnType<typeof spyOn>;
beforeAll(async () => void (await emptyDatabase()), 60_000);
beforeEach(async () => {
  db = await emptyDatabase();
  await db.insert(users).values(["ada", "grace"].map((id) => ({ id, name: id, email: `${id}@example.com` })));
  errors = spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errors.mockRestore());

const as = (user: string | null) => ({ who: async () => (user ? { id: user } : null), db: () => db, files: () => testBucket().files });

interface Reply {
  status: number;
  error?: string;
  message?: string;
  entry?: Entry;
  deleted?: { id: string; deletedAt: string };
}
interface Page {
  status: number;
  error?: string;
  entries: Entry[];
  deleted: { id: string; deletedAt: string }[];
  next: string;
  more: boolean;
}
async function reply<T>(response: Response): Promise<T> {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return { status: response.status, ...(await response.json()) };
}
const request = (method: string, pathname: string, body?: unknown, headers = {}) =>
  new Request(`${ORIGIN}/api/v1/entries${pathname}`, {
    method,
    headers: { ...(body !== undefined && { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
const save = async (user: string | null, id: string, body: unknown, headers = {}) =>
  reply<Reply>(await handleSave(request("PUT", `/${id}`, body, headers), id, as(user)));
const remove = async (user: string | null, id: string, headers = {}) =>
  reply<Reply>(await handleDelete(request("DELETE", `/${id}`, undefined, headers), id, as(user)));
const read = async (user: string | null, since?: string) =>
  reply<Page>(await handleChanges(request("GET", since === undefined ? "" : `?since=${since}`), as(user)));

describe("saving", () => {
  test("creates an entry and gives it back as it was given", async () => {
    const saved = await save("ada", ID, { ...rain, words: "Everything smelled of it." });
    expect(saved.status).toBe(200);
    expect(saved.entry).toMatchObject({ id: ID, ...rain, words: "Everything smelled of it." });
    expect(Math.abs(Date.parse(saved.entry!.changedAt) - Date.now())).toBeLessThan(60_000);
    expect((await read("ada")).entries).toEqual([saved.entry!]);
  });

  test("the same save twice changes nothing, new or edited", async () => {
    const first = await save("ada", ID, rain);
    // The same JSON with its keys in another order, and the ID as Swift writes it.
    const again = { timing: { end: null, start: { about: true, from: { month: 6, year: 2009 }, v: 1 } }, name: "Rain", words: "" };
    expect(await save("ada", ID.toUpperCase(), again)).toEqual(first);
    const edit = { ...rain, name: "Hail", version: first.entry!.version };
    const second = await save("ada", ID, edit);
    expect(second.entry!.version).toBeGreaterThan(first.entry!.version);
    expect(await save("ada", ID, edit)).toEqual(second);
    expect((await read("ada")).entries).toEqual([second.entry!]);
  });

  test("a save that changes no words gets a new version and keeps the time", async () => {
    const { entry } = await save("ada", ID, rain);
    const body = { ...rain, version: entry!.version };
    const again = await save("ada", ID, body);
    expect(again.entry!.version).toBeGreaterThan(entry!.version);
    expect({ ...again.entry!, version: 0 }).toEqual({ ...entry!, version: 0 });
    expect(await save("ada", ID, body)).toEqual(again);
  });

  test("an edit replaces everything, so words left out are gone", async () => {
    const { entry } = await save("ada", ID, { ...rain, words: "Everything smelled of it." });
    const edited = await save("ada", ID, { name: "Hail", timing: { ...timing, end: "ongoing" }, version: entry!.version });
    expect(edited.entry).toMatchObject({ name: "Hail", timing: { end: "ongoing" } });
    expect(edited.entry).not.toHaveProperty("words");
  });

  test("a save made from an old version changes nothing and gets the current entry", async () => {
    const { entry: first } = await save("ada", ID, rain);
    const { entry: second } = await save("ada", ID, { ...rain, name: "Hail", version: first!.version });
    for (const version of [first!.version, null, undefined, second!.version + 50]) {
      expect(await save("ada", ID, { ...rain, name: "Snow", version })).toMatchObject({
        status: 409, error: "changed_elsewhere", entry: second!,
      });
    }
    // The first save, arriving again late.
    expect((await save("ada", ID, rain)).status).toBe(409);
    expect((await read("ada")).entries).toEqual([second!]);
    expect((await save("ada", ID, { ...rain, name: "Snow", version: second!.version })).status).toBe(200);
  });

  test.each<[string, unknown, number, string]>([
    ["no name", { timing }, 422, "name_missing"],
    ["a long name", { ...rain, name: "x".repeat(MAX_NAME_LENGTH + 1) }, 422, "name_too_long"],
    ["too many words", { ...rain, words: "x".repeat(MAX_WORDS_LENGTH + 1) }, 422, "words_too_long"],
    ["a null character", { ...rain, words: "a\0b" }, 422, "text_unreadable"],
    ["half an emoji", `{"name":"\\ud83c","timing":${JSON.stringify(timing)}}`, 422, "text_unreadable"],
    ["no date", { name: "Rain" }, 422, "date_missing"],
    ["next year", { ...rain, timing: { start: { v: 1, from: { year: new Date().getFullYear() + 2 }, about: false }, end: null } }, 422, "date_in_future"],
    ["a type", { ...rain, type: "event" }, 400, "invalid_request"],
    ["a version that is not one", { ...rain, version: "1" }, 400, "invalid_request"],
    ["a list", [rain], 400, "invalid_request"],
    ["null", null, 400, "invalid_request"],
    ["something that is not JSON", "Rain", 400, "invalid_request"],
    ["something enormous", { ...rain, words: "x".repeat(1_100_000) }, 400, "invalid_request"],
  ])("refuses %s", async (_, body, status, error) => {
    const refused = await save("ada", ID, body);
    expect(refused).toMatchObject({ status, error });
    expect(refused.message).toEndWith(".");
    expect(await db.select().from(entries)).toEqual([]);
  });

  test("refuses an ID that is not a UUID, and a body that is not called JSON", async () => {
    expect(await save("ada", "7", rain)).toMatchObject({ status: 400, error: "invalid_request" });
    expect(await save("ada", ID, rain, { "content-type": "text/plain" })).toMatchObject({ status: 400 });
  });

  test("the longest entry there can be fits", async () => {
    const words = "x" + "\u0001".repeat(MAX_WORDS_LENGTH - 1);
    expect((await save("ada", ID, { ...rain, words })).entry?.words).toBe(words);
  });

  test("a date somewhere already tomorrow is let through", async () => {
    const soon = new Date(Date.now() + 13 * 3600_000);
    const from = { year: soon.getUTCFullYear(), month: soon.getUTCMonth() + 1, day: soon.getUTCDate() };
    const today = { start: { v: 1, from, about: false }, end: null };
    expect((await save("ada", ID, { ...rain, timing: today })).status).toBe(200);
  });
});

describe("an entry without a name", () => {
  const words = "Everything smelled of it.";
  test("can hold words alone, or nothing, and comes back with an empty name", async () => {
    expect((await save("ada", ID, { name: " ", timing, words })).entry).toMatchObject({ name: "", words });
    const bare = await save("ada", OTHER_ID, { name: "", timing });
    expect(bare.entry).toMatchObject({ name: "" });
    expect(await save("ada", OTHER_ID, { name: "", timing, words: " " })).toEqual(bare);
    expect((await read("ada")).entries).toEqual([expect.objectContaining({ words }), bare.entry!]);
  });

  test("can be named later, and an old request does not take the name again", async () => {
    const { entry } = await save("ada", ID, { name: "", timing });
    const named = await save("ada", ID, { ...rain, version: entry!.version });
    expect(named.entry!.name).toBe("Rain");
    expect(await save("ada", ID, { name: "", timing })).toMatchObject({ status: 409, entry: named.entry! });
  });

  test("the last of what it says cannot be taken from one with no photo", async () => {
    const { entry } = await save("ada", ID, rain);
    expect(await save("ada", ID, { name: "", timing, version: entry!.version })).toMatchObject({ status: 422, error: "name_missing" });
    expect((await read("ada")).entries).toEqual([entry!]);
    expect((await save("ada", ID, { name: "", words, timing, version: entry!.version })).entry).toMatchObject({ name: "", words });
  });
});

describe("an entry stored before the rules became stricter", () => {
  const odd = { start: { v: 1, from: { year: 9999, mood: "?" }, about: false }, end: "someday" };
  beforeEach(async () => {
    await db.insert(changeCounters).values({ ownerId: "ada", last: 1 });
    await db.insert(entries).values({
      ownerId: "ada", id: ID, name: "x".repeat(900), timing: odd as unknown as EntryTiming,
      version: 1, changedAt: new Date(), createdAt: new Date(),
    });
    await save("ada", OTHER_ID, rain);
  });

  test("still reads back, and takes nothing else down with it", async () => {
    expect((await read("ada")).entries).toMatchObject([{ id: ID, timing: odd }, { id: OTHER_ID }]);
  });

  test("can be renamed, but not given another date that breaks them", async () => {
    expect(await save("ada", ID, { name: "Odd", timing: odd, version: 1 })).toMatchObject({
      status: 200, entry: { name: "Odd", timing: odd },
    });
    expect((await save("ada", ID, { name: "Odd", timing: { ...odd, end: null }, version: 1 })).status).toBe(400);
    // Nobody else gets to use it.
    expect((await save("grace", ID, { name: "Odd", timing: odd, version: 1 })).status).toBe(400);
  });
});

describe("deleting", () => {
  test("leaves only the ID, the owner, and the time", async () => {
    await save("ada", ID, { ...rain, words: "Everything smelled of it." });
    const gone = await remove("ada", ID.toUpperCase());
    expect(gone).toMatchObject({ status: 200, deleted: { id: ID } });
    const [row] = await db.select().from(entries);
    expect(row).toEqual({
      ownerId: "ada", id: ID, deleted: true, version: expect.any(Number), changedAt: new Date(gone.deleted!.deletedAt),
      name: null, timing: null, words: null, createdAt: null,
    });
    expect(await read("ada")).toMatchObject({ entries: [], deleted: [gone.deleted!] });
    // Again changes nothing, not even the time.
    expect(await remove("ada", ID)).toEqual(gone);
    expect((await db.select().from(entries))[0]).toEqual(row);
  });

  test("no save brings it back", async () => {
    const { entry } = await save("ada", ID, rain);
    await remove("ada", ID);
    for (const body of [rain, { ...rain, version: entry!.version }, { ...rain, version: entry!.version + 1 }]) {
      expect(await save("ada", ID, body)).toMatchObject({ status: 410, error: "deleted" });
    }
    expect((await read("ada")).entries).toEqual([]);
  });

  test("wins over a first save that is still on its way", async () => {
    expect((await remove("ada", ID)).status).toBe(200);
    expect((await save("ada", ID, rain)).status).toBe(410);
  });

  describe("with a version", () => {
    const removeAt = async (version: string | number, id = ID) =>
      reply<Reply>(await handleDelete(request("DELETE", `/${id}?version=${version}`), id, as("ada")));

    test("deletes the one that has it", async () => {
      const { entry } = await save("ada", ID, rain);
      expect(await removeAt(entry!.version)).toMatchObject({ status: 200, deleted: { id: ID } });
      expect((await read("ada")).entries).toEqual([]);
    });
    test("changes nothing when it was changed since, and says what it is now", async () => {
      const { entry: old } = await save("ada", ID, rain);
      const { entry: now } = await save("ada", ID, { ...rain, words: "Written just now.", version: old!.version });
      for (const version of [old!.version, now!.version + 1, 0]) {
        expect(await removeAt(version)).toMatchObject({ status: 409, error: "changed_elsewhere", entry: now });
      }
      expect((await read("ada")).entries).toEqual([now!]);
      expect((await removeAt(now!.version)).status).toBe(200);
    });
    test("answers the same when it is deleted already, or was never there", async () => {
      const { entry } = await save("ada", ID, rain);
      const { deleted } = await removeAt(entry!.version);
      expect(await removeAt(entry!.version)).toMatchObject({ status: 200, deleted });
      expect((await removeAt(0, OTHER_ID)).status).toBe(200);
      expect((await save("ada", OTHER_ID, rain)).status).toBe(410);
    });
    test("one that cannot be read deletes nothing", async () => {
      await save("ada", ID, rain);
      for (const version of ["", "-1", "1.5", "latest", "9".repeat(16)]) {
        expect(await removeAt(version)).toMatchObject({ status: 400, error: "invalid_request" });
      }
      expect((await read("ada")).entries).toHaveLength(1);
    });
  });

  test("the database refuses a deleted entry that still holds something", async () => {
    await save("ada", ID, rain);
    await expect((async () => db.update(entries).set({ deleted: true }))()).rejects.toThrow();
    await remove("ada", ID);
    await expect((async () => db.update(entries).set({ words: "Still here" }))()).rejects.toThrow();
  });
});

describe("two people", () => {
  // Everything one person can do with an ID, and everything they can see come of it.
  const useId = async (id: string) => {
    const steps = [
      await read("grace"),
      await save("grace", id, { ...rain, name: "Hail", version: 1 }),
      await save("grace", id, { ...rain, name: "Snow" }),
      await read("grace"),
      await remove("grace", id),
      await save("grace", id, rain),
      await read("grace"),
    ];
    return JSON.parse(JSON.stringify(steps).replaceAll(id, "ID").replace(/"(changed|deleted)At":"[^"]*"/g, '"at":""'));
  };

  test("an ID that is someone else's is exactly like one nobody has", async () => {
    const { entry } = await save("ada", ID, { ...rain, words: "Private." });
    const taken = await useId(ID);
    expect(taken.map((step: Reply) => step.status)).toEqual([200, 200, 409, 200, 200, 410, 200]);
    // Ada's is untouched by all of it.
    expect(await read("ada")).toMatchObject({ entries: [entry!], deleted: [] });

    await db.delete(entries).where(eq(entries.ownerId, "grace"));
    await db.delete(changeCounters).where(eq(changeCounters.ownerId, "grace"));
    expect(await useId(OTHER_ID)).toEqual(taken);
  });

  test("a deleted one is too", async () => {
    await remove("ada", ID);
    expect((await save("grace", ID, rain)).status).toBe(200);
    expect(await read("grace")).toMatchObject({ entries: [{ id: ID }], deleted: [] });
  });

  test("neither one's changes show in the other's numbers", async () => {
    for (let count = 0; count < 3; count++) await save("ada", crypto.randomUUID(), rain);
    expect((await save("grace", ID, rain)).entry!.version).toBe(1);
  });
});

describe("what changed since", () => {
  test("is only what is new, deletions included", async () => {
    const { entry } = await save("ada", ID, rain);
    await save("ada", OTHER_ID, rain);
    const start = await read("ada");
    expect(start).toMatchObject({ entries: [{ id: ID }, { id: OTHER_ID }], more: false });
    expect(await read("ada", start.next)).toMatchObject({ entries: [], deleted: [], next: start.next, more: false });

    await save("ada", ID, { ...rain, name: "Hail", version: entry!.version });
    await remove("ada", OTHER_ID);
    const news = await read("ada", start.next);
    expect(news).toMatchObject({ entries: [{ id: ID, name: "Hail" }], deleted: [{ id: OTHER_ID }] });
    // Saves that changed nothing are not news.
    await save("ada", ID, { ...rain, name: "Hail" });
    await remove("ada", OTHER_ID);
    expect(await read("ada", news.next)).toMatchObject({ entries: [], deleted: [], next: news.next });
  });

  test("starts empty", async () => {
    expect(await read("ada")).toMatchObject({ status: 200, entries: [], deleted: [], next: "0", more: false });
    expect(await read("ada", "0")).toMatchObject({ status: 200 });
  });

  const fill = async (count: number, words: string) => {
    await db.insert(changeCounters).values({ ownerId: "ada", last: count });
    await db.execute(sql`insert into entries (owner_id, id, name, timing, words, version, changed_at, created_at)
      select 'ada', gen_random_uuid(), 'n' || n, ${JSON.stringify(timing)}::jsonb, ${words}::text, n, now(), now()
      from generate_series(1, ${count}::int) n`);
  };
  async function readAll() {
    const pages: Page[] = [];
    do pages.push(await read("ada", pages.at(-1)?.next));
    while (pages.at(-1)!.more);
    return pages;
  }

  test("comes in pages when there are thousands, with none missing or twice", async () => {
    await fill(PAGE_ROWS * 2, "");
    const pages = await readAll();
    expect(pages.map((page) => page.entries.length)).toEqual([PAGE_ROWS, PAGE_ROWS]);
    expect(pages.flatMap((page) => page.entries.map((entry) => entry.name))).toEqual(
      Array.from({ length: PAGE_ROWS * 2 }, (_, index) => `n${index + 1}`),
    );
  });

  test("keeps every page small enough to send, however long the entries are", async () => {
    // The worst there is: each of these takes six characters in JSON.
    await fill(25, "\u0001".repeat(MAX_WORDS_LENGTH));
    const pages = await readAll();
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(JSON.stringify(page).length).toBeLessThan(PAGE_BYTES + 100_000);
    expect(pages.flatMap((page) => page.entries)).toHaveLength(25);
  });

  test.each(["-1", "x", "1.5", "", "9999999999999999", "2"])("refuses since=%p", async (since) => {
    await save("ada", ID, rain);
    expect(await read("ada", since)).toMatchObject({ status: 400, error: "bad_since" });
  });
});

describe("who is asking", () => {
  test("nobody gets nothing", async () => {
    for (const answer of [await read(null), await save(null, ID, rain), await remove(null, ID)]) {
      expect(answer).toMatchObject({ status: 401, error: "signed_out" });
    }
    expect(await db.select().from(entries)).toEqual([]);
  });

  test("a request meant for someone else than who is signed in is refused", async () => {
    const meant = (user: string) => save("ada", ID, rain, { "kairoscope-user": user });
    expect(await meant("grace")).toMatchObject({ status: 403, error: "another_person" });
    expect(await db.select().from(entries)).toEqual([]);
    expect((await meant("ada")).status).toBe(200);
  });

  test.each<[string, Record<string, string>, boolean]>([
    ["our own page", { "sec-fetch-site": "same-origin", origin: ORIGIN }, true],
    ["our own page in an old browser", { origin: ORIGIN }, true],
    ["a native app", {}, true],
    ["another address under the same domain", { "sec-fetch-site": "same-site", origin: "https://other.kairoscope.test" }, false],
    ["another site", { "sec-fetch-site": "cross-site", origin: "https://example.com" }, false],
    ["another site in an old browser", { origin: "https://example.com" }, false],
    ["a page that hides where it is", { origin: "null" }, false],
  ])("a write from %s", async (_, headers, allowed) => {
    expect((await save("ada", ID, rain, headers)).status).toBe(allowed ? 200 : 403);
    expect((await remove("ada", ID, headers)).status).toBe(allowed ? 200 : 403);
  });
});

test("a failing database answers 503, and what the person wrote is not in the logs", async () => {
  const lines: string[] = [];
  errors.mockImplementation((...parts: unknown[]) => void lines.push(Bun.inspect(parts)));
  const secret = { ...rain, name: "Secret name", words: "Secret words" };
  await db.execute("alter table entries add constraint nothing check (name is null) not valid");
  try {
    expect(await save("ada", ID, secret)).toMatchObject({ status: 503, error: "unavailable" });
  } finally {
    await db.execute("alter table entries drop constraint nothing");
  }
  await db.execute("alter table entries rename to entries_away");
  try {
    expect((await save("ada", ID, secret)).status).toBe(503);
    expect((await remove("ada", ID)).status).toBe(503);
    expect((await read("ada")).status).toBe(503);
  } finally {
    await db.execute("alter table entries_away rename to entries");
  }
  // The parser quotes the text it could not read.
  await save("ada", ID, `{"name": Secret`);
  expect(lines).toHaveLength(4);
  expect(lines.join("\n")).toContain("nothing");
  expect(lines.join("\n")).not.toContain("Secret");
});

test("API.md lists every error, with its status", () => {
  const doc = readFileSync(path.join(import.meta.dir, "../../app/api/v1/API.md"), "utf8");
  // Signing in has a table of its own, for addresses outside this API.
  const listed = [...doc.slice(doc.indexOf("\n## Errors")).matchAll(/^\| (\d{3}) \| `(\w+)`/gm)].map(([, status, code]) => `${code} ${status}`);
  const real = [
    ...Object.entries(API_ERRORS).map(([code, [status]]) => `${code} ${status}`),
    ...Object.keys({ ...ENTRY_PROBLEMS, ...PHOTO_PROBLEMS }).map((code) => `${code} ${code === "invalid_request" ? 400 : 422}`),
  ];
  expect(listed.sort()).toEqual(real.sort());
});
