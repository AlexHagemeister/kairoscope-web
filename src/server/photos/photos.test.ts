import { afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import type { Entry } from "@/core/entry";
import type { DeletedPhoto, Photo } from "@/core/photo";
import type { Db } from "@/server/db/client";
import { changeCounters, entries, photos, users } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { handleChanges, handleDelete, handleSave } from "@/server/entries/handler";
import type { UploadLink } from "./files";
import {
  handleAddPhoto, handleDailyErase, handleDeletePhoto, handleMovePhoto, handlePhotoChanges, handlePhotoLinks,
} from "./handler";
import { PAGE_ROWS } from "./store";
import { testBucket } from "./test-files";

const ORIGIN = "https://kairoscope.test";
const ENTRY = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11";
const ID = "7f0c1d8e-93f7-4a7b-8f41-1c4a5b6d7e8f";
const OTHER_ID = "c2a9f0f4-33c3-4f62-9b39-0c5f1c7f2f10";
const SECRET = "a-cron-secret";
const taken = { v: 1, from: { year: 2009, month: 6, day: 14, hour: 15, minute: 32, second: 10 }, about: false } as const;
const facts = {
  entryId: ENTRY, place: 1, taken, type: "image/heic", bytes: 5_000_000, width: 4032, height: 3024, smallBytes: 80_000,
};

let db: Db;
let bucket: ReturnType<typeof testBucket>;
let errors: ReturnType<typeof spyOn>;
beforeAll(async () => void (await emptyDatabase()), 60_000);
beforeEach(async () => {
  db = await emptyDatabase();
  bucket = testBucket();
  await db.insert(users).values(["ada", "grace"].map((id) => ({ id, name: id, email: `${id}@example.com` })));
  errors = spyOn(console, "error").mockImplementation(() => {});
  await saveEntry("ada", ENTRY);
});
afterEach(() => errors.mockRestore());

interface Reply {
  status: number;
  error?: string;
  photo?: Photo;
  uploads?: UploadLink[];
  deleted?: DeletedPhoto;
  deletedEntry?: { id: string; deletedAt: string };
  links?: Record<string, { url: string; until: string }>;
}
interface Page {
  status: number;
  photos: Photo[];
  deleted: DeletedPhoto[];
  next: string;
  more: boolean;
}
const backend = (user: string | null) => ({
  who: async () => (user ? { id: user } : null), db: () => db, files: () => bucket.files,
});
const request = (method: string, path: string, body?: unknown, headers = {}) =>
  new Request(`${ORIGIN}/api/v1/${path}`, {
    method,
    headers: { ...(body !== undefined && { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
async function reply<T = Reply>(response: Response): Promise<T> {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return { status: response.status, ...(await response.json()) };
}
const saveEntry = async (user: string, id: string) =>
  handleSave(
    request("PUT", `entries/${id}`, { name: "Rain", timing: { start: { v: 1, from: { year: 2009 }, about: true }, end: null } }),
    id, backend(user),
  );
const removeEntry = async (user: string, id: string) =>
  handleDelete(request("DELETE", `entries/${id}`), id, backend(user));
const ask = async (user: string | null, id: string, change: object = {}, headers = {}) =>
  reply(await handleAddPhoto(request("PUT", `photos/${id}`, { ...facts, ...change }, headers), id, backend(user)));
const move = async (user: string | null, id: string, body: unknown) =>
  reply(await handleMovePhoto(request("PATCH", `photos/${id}`, body), id, backend(user)));
const remove = async (user: string | null, id: string) =>
  reply(await handleDeletePhoto(request("DELETE", `photos/${id}`), id, backend(user)));
const read = async (user: string | null, since?: string) =>
  reply<Page>(await handlePhotoChanges(request("GET", `photos${since === undefined ? "" : `?since=${since}`}`), backend(user)));
const links = async (user: string | null, ids: unknown, copy: unknown = "small") =>
  reply(await handlePhotoLinks(request("POST", "photos/links", { copy, ids }), backend(user)));
const daily = async (secret = SECRET) =>
  reply<{ status: number; abandoned?: number; emptied?: number; done?: number; failed?: number }>(
    await handleDailyErase(request("GET", "cron", undefined, { authorization: `Bearer ${secret}` }), SECRET, backend(null)),
  );
const sizeOf = { full: facts.bytes, small: facts.smallBytes };
const send = ({ uploads }: Reply) => uploads!.map((upload) => bucket.put(upload, sizeOf[upload.copy]));

/** The whole way, as an app does it. */
async function add(user: string, id: string, change: object = {}) {
  expect(send(await ask(user, id, change))).toEqual([200, 200]);
  const { photo } = await ask(user, id, change);
  return photo!;
}
/** Makes it as if everything so far happened `days` ago. */
const later = (days: number) =>
  db.execute(sql`update photos set links_until = links_until - ${days} * interval '1 day', changed_at = changed_at - ${days} * interval '1 day'`);
const rowOf = async (id: string) => (await db.select().from(photos).where(eq(photos.id, id)))[0];

describe("adding a photo", () => {
  test("asks for both files, then keeps the photo as it was described", async () => {
    const first = await ask("ada", ID.toUpperCase());
    expect(first).toMatchObject({ status: 200, uploads: [{ copy: "full" }, { copy: "small" }] });
    expect(first).not.toHaveProperty("photo");
    expect(send(first)).toEqual([200, 200]);
    const { status, photo, uploads } = await ask("ada", ID);
    expect({ status, uploads }).toEqual({ status: 200, uploads: [] });
    expect(photo).toEqual({ ...facts, smallBytes: undefined, id: ID, version: expect.any(Number), changedAt: expect.any(String) } as never);
    expect((await read("ada")).photos).toEqual([photo!]);
  });

  test("a photo whose file has no date has none, not today's", async () => {
    expect(await add("ada", ID, { taken: null })).not.toHaveProperty("taken");
    expect((await rowOf(ID)).taken).toBeNull();
  });

  test("goes on from wherever it was cut off, and doing it all again changes nothing", async () => {
    const [full] = (await ask("ada", ID)).uploads!;
    bucket.put(full, facts.bytes);
    const second = await ask("ada", ID);
    expect(second.uploads!.map((upload) => upload.copy)).toEqual(["small"]);
    send(second);
    const { photo } = await ask("ada", ID);
    const { version } = await rowOf(ID);
    expect((await ask("ada", ID)).photo).toEqual(photo);
    expect((await rowOf(ID)).version).toBe(version);
    // The first link again, with other bytes of the same size: refused.
    expect(bucket.put(full, facts.bytes)).toBe(412);
  });

  test("a small copy that came out a different size the second time is fine", async () => {
    await ask("ada", ID);
    const again = await ask("ada", ID, { smallBytes: 70_000 });
    expect(again.uploads!.map((upload) => bucket.put(upload, upload.copy === "full" ? facts.bytes : 70_000))).toEqual([200, 200]);
    expect((await ask("ada", ID)).photo?.id).toBe(ID);
  });

  test("is seen by nobody until both files are there", async () => {
    const started = await ask("ada", ID);
    const nothing = async () => {
      expect(await read("ada")).toMatchObject({ photos: [], deleted: [] });
      expect((await links("ada", [ID])).links).toEqual({});
      expect((await move("ada", ID, { place: 2, version: 1 })).error).toBe("no_photo");
    };
    await nothing();
    bucket.put(started.uploads![0], facts.bytes);
    await ask("ada", ID);
    await nothing();
  });

  test("one ID is one photo", async () => {
    await ask("ada", ID);
    expect(await ask("ada", ID, { bytes: 4 })).toMatchObject({ status: 409, error: "photo_differs" });
    send(await ask("ada", ID));
    await ask("ada", ID);
    for (const change of [{ bytes: 4 }, { taken: null }, { type: "image/jpeg" }, { width: 1 }]) {
      expect(await ask("ada", ID, change)).toMatchObject({ status: 409, error: "photo_differs" });
    }
    // Where it goes is not part of what it is. A late first request does not move it back.
    expect((await ask("ada", ID, { place: 9 })).photo?.place).toBe(1);
  });

  test("needs an entry that is there", async () => {
    expect(await ask("ada", ID, { entryId: OTHER_ID })).toMatchObject({ status: 404, error: "no_entry" });
    await removeEntry("ada", ENTRY);
    expect(await ask("ada", ID)).toMatchObject({ status: 410, error: "deleted" });
    expect(await db.select().from(photos)).toEqual([]);
  });

  test("a storage that is down is an answer to try again on", async () => {
    bucket.breakDown(true);
    expect(await ask("ada", ID)).toMatchObject({ status: 503, error: "unavailable" });
    bucket.breakDown(false);
    expect((await add("ada", ID)).id).toBe(ID);
  });

  test("refuses what core refuses, with its code", async () => {
    expect(await ask("ada", ID, { type: "image/svg+xml" })).toMatchObject({ status: 422, error: "photo_type_unknown" });
    expect(await ask("ada", ID, { bytes: 1e9 })).toMatchObject({ status: 422, error: "photo_too_large" });
    expect(await ask("ada", "7")).toMatchObject({ status: 400, error: "invalid_request" });
  });
});

describe("the order of an entry's photos", () => {
  test("moving one takes the version the person was looking at", async () => {
    const photo = await add("ada", ID);
    const body = { place: 0.5, version: photo.version };
    const moved = await move("ada", ID, body);
    expect(moved).toMatchObject({ status: 200, photo: { place: 0.5 } });
    expect(moved.photo!.version).toBeGreaterThan(photo.version);
    // The same request again, and then a late one from another device.
    expect(await move("ada", ID, body)).toEqual(moved);
    expect(await move("ada", ID, { place: 7, version: photo.version })).toMatchObject({
      status: 409, error: "changed_elsewhere", photo: moved.photo,
    });
    expect((await read("ada", String(photo.version))).photos).toEqual([moved.photo!]);
  });

  test("refuses a request that is not one", async () => {
    for (const body of [{ place: 1 }, { version: 1 }, { place: "1", version: 1 }, { place: 1, version: 1, taken: null }]) {
      expect(await move("ada", ID, body)).toMatchObject({ status: 400, error: "invalid_request" });
    }
  });
});

describe("deleting", () => {
  test("a photo erases both files and leaves only the ID, the owner, and the time", async () => {
    await add("ada", ID);
    expect(bucket.stored.size).toBe(2);
    const gone = await remove("ada", ID.toUpperCase());
    expect(gone).toMatchObject({ status: 200, deleted: { id: ID } });
    expect(bucket.stored.size).toBe(0);
    expect(await read("ada")).toMatchObject({ photos: [], deleted: [gone.deleted!] });
    expect(await rowOf(ID)).toMatchObject({ stage: "deleted", entryId: null, taken: null, type: null, bytes: null, createdAt: null });
    expect(await remove("ada", ID)).toEqual(gone);
    expect((await links("ada", [ID], "full")).links).toEqual({});
    expect(await ask("ada", ID)).toMatchObject({ status: 410, error: "deleted" });
  });

  test("an entry deletes its photos, finished or not, each with a number of its own", async () => {
    await add("ada", ID);
    send(await ask("ada", OTHER_ID));
    const elsewhere = crypto.randomUUID();
    await saveEntry("ada", elsewhere);
    const stays = await add("ada", crypto.randomUUID(), { entryId: elsewhere });
    const { next } = await read("ada");
    await removeEntry("ada", ENTRY);
    const news = await read("ada", next);
    expect(news.deleted.map((photo) => photo.id).sort()).toEqual([ID, OTHER_ID].sort());
    expect(Number(news.next)).toBeGreaterThan(Number(next) + 1);
    expect([...bucket.stored.keys()].every((key) => key.includes(stays.id))).toBe(true);
    expect((await read("ada")).photos).toEqual([stays]);
    // The numbers were really taken: the next one is not used twice.
    expect((await move("ada", stays.id, { place: 3, version: stays.version })).photo!.version).toBeGreaterThan(Number(news.next));
    await removeEntry("ada", ENTRY);
    expect((await read("ada", news.next)).deleted).toEqual([]);
  });

  test("one erases only its own files, and again when repeated", async () => {
    const late = await ask("ada", ID);
    await remove("ada", ID);
    send(late);
    await remove("ada", OTHER_ID);
    expect(bucket.stored.size).toBe(2);
    await remove("ada", ID);
    expect(bucket.stored.size).toBe(0);
  });

  test("while storage is down still counts, and the files go the next day", async () => {
    await add("ada", ID);
    await add("ada", OTHER_ID);
    bucket.breakDown(true);
    expect((await remove("ada", ID)).status).toBe(200);
    expect((await removeEntry("ada", ENTRY)).status).toBe(200);
    expect(await read("ada")).toMatchObject({ photos: [], deleted: [{ id: ID }, { id: OTHER_ID }] });
    expect(bucket.stored.size).toBe(4);
    expect(await daily()).toMatchObject({ status: 500, failed: 2 });
    bucket.breakDown(false);
    await later(2);
    expect(await daily()).toMatchObject({ status: 200, done: 2, failed: 0 });
    expect(bucket.stored.size).toBe(0);
    expect(await daily()).toMatchObject({ status: 200, done: 0 });
  });

  test("a file that lands after its photo was deleted is erased too", async () => {
    const started = await ask("ada", ID);
    await remove("ada", ID);
    expect(send(started)).toEqual([200, 200]);
    expect(await ask("ada", ID)).toMatchObject({ status: 410 });
    // Erased at the next run, and kept on the list while more could come.
    expect(await daily()).toMatchObject({ status: 200, done: 0 });
    expect(bucket.stored.size).toBe(0);
    send(await ask("ada", OTHER_ID));
    await later(2);
    expect(await daily()).toMatchObject({ done: 2 });
    expect((await rowOf(ID)).filesToErase).toBe(false);
  });

  test("an ID that was never used marks it, so a first request on its way is refused", async () => {
    expect((await remove("ada", ID)).status).toBe(200);
    expect(await ask("ada", ID)).toMatchObject({ status: 410 });
  });

  test("the database refuses a deleted photo that still holds something", async () => {
    await add("ada", ID);
    await expect((async () => db.update(photos).set({ stage: "deleted" }))()).rejects.toThrow();
  });
});

describe("an entry that is only photos", () => {
  const timing = { start: { v: 1, from: { year: 2009 }, about: true }, end: null };
  const save = async (user: string, id: string, body: object) =>
    reply<{ status: number; entry?: Entry }>(await handleSave(request("PUT", `entries/${id}`, { timing, ...body }), id, backend(user)));
  const entriesOf = async (user: string) =>
    (await reply<{ status: number; entries: Entry[]; deleted: { id: string }[] }>(await handleChanges(request("GET", "entries"), backend(user))));
  const BARE = "11111111-1111-4111-8111-111111111111";
  const bare = { entryId: BARE };
  const agoDays = (days: number) => db.execute(sql`update entries set changed_at = changed_at - ${days} * interval '1 day'`);
  beforeEach(async () => void (await save("ada", BARE, { name: "" })));

  test("goes with its last photo, and not before", async () => {
    await add("ada", ID, bare);
    await add("ada", OTHER_ID, bare);
    expect(await remove("ada", ID)).not.toHaveProperty("deletedEntry");
    const last = await remove("ada", OTHER_ID);
    expect(last).toMatchObject({ status: 200, deleted: { id: OTHER_ID }, deletedEntry: { id: BARE } });
    expect(await entriesOf("ada")).toMatchObject({ entries: [{ id: ENTRY }], deleted: [last.deletedEntry!] });
    // The answer was lost, and it is asked again.
    expect(await remove("ada", OTHER_ID)).toEqual({ status: 200, deleted: last.deleted });
    expect(await ask("ada", crypto.randomUUID(), bare)).toMatchObject({ status: 410 });
  });

  test("goes when its photo is given up halfway", async () => {
    await ask("ada", ID, bare);
    expect(await remove("ada", ID)).toMatchObject({ deletedEntry: { id: BARE } });
  });

  test("stays once it says something, in a name or in words", async () => {
    for (const body of [{ name: "Rain" }, { name: "", words: "Rain" }]) {
      const id = crypto.randomUUID();
      await save("ada", id, body);
      const photo = await add("ada", crypto.randomUUID(), { entryId: id });
      expect(await remove("ada", photo.id)).not.toHaveProperty("deletedEntry");
    }
    expect((await entriesOf("ada")).deleted).toEqual([]);
  });

  test("can lose its name while it has a photo", async () => {
    const { entry } = await save("ada", BARE, { name: "Rain", version: (await entriesOf("ada")).entries.find(({ id }) => id === BARE)!.version });
    await add("ada", ID, bare);
    expect((await save("ada", BARE, { name: "", version: entry!.version })).entry).toMatchObject({ name: "" });
  });

  test("nobody else's goes with it, even under the same ID", async () => {
    await save("grace", BARE, { name: "" });
    await add("ada", ID, bare);
    await remove("grace", ID);
    await remove("ada", ID);
    expect((await entriesOf("grace")).entries).toMatchObject([{ id: BARE }]);
  });

  test("is cleaned up when its photo never comes, two days later, and nothing else is", async () => {
    const [waits, says] = [crypto.randomUUID(), crypto.randomUUID()];
    await save("ada", waits, { name: "" });
    await ask("ada", ID, { entryId: waits });
    await save("ada", says, { name: "", words: "Rain" });
    await agoDays(1);
    expect(await daily()).toMatchObject({ emptied: 0 });
    await agoDays(1.1);
    expect(await daily()).toMatchObject({ status: 200, emptied: 1 });
    const { entries: left, deleted } = await entriesOf("ada");
    expect(left.map(({ id }) => id).sort()).toEqual([ENTRY, waits, says].sort());
    expect(deleted.map(({ id }) => id)).toEqual([BARE]);
    // Once its upload is given up on, the one that waited goes too.
    await later(3);
    expect(await daily()).toMatchObject({ abandoned: 1, emptied: 1 });
  });
});

describe("an upload nobody finished", () => {
  test("is cleaned up, and the ID can be used again", async () => {
    send({ ...(await ask("ada", ID)) });
    await later(1);
    // The link ran out less than a day ago, so it may still be under way.
    expect(await daily()).toMatchObject({ abandoned: 0 });
    await later(1);
    expect(await daily()).toMatchObject({ status: 200, abandoned: 1, done: 1 });
    expect(bucket.stored.size).toBe(0);
    expect(await db.select().from(photos)).toEqual([]);
    expect(await read("ada")).toMatchObject({ photos: [], deleted: [] });
    expect((await add("ada", ID, { bytes: facts.bytes })).id).toBe(ID);
  });

  test("cannot be picked up while its files are being erased", async () => {
    await ask("ada", ID);
    await later(2);
    bucket.breakDown(true);
    await daily();
    bucket.breakDown(false);
    expect(await ask("ada", ID)).toMatchObject({ status: 503, error: "unavailable" });
    expect(await daily()).toMatchObject({ done: 1 });
    expect((await ask("ada", ID)).uploads).toHaveLength(2);
  });

  test("is not cleaned up when someone comes back to it", async () => {
    send(await ask("ada", ID));
    await later(2);
    expect((await ask("ada", ID)).photo?.id).toBe(ID);
    expect(await daily()).toMatchObject({ abandoned: 0, done: 0 });
    expect(bucket.stored.size).toBe(2);
  });
});

test("the daily run needs the secret, and an unset secret lets nobody in", async () => {
  expect((await daily("wrong")).status).toBe(401);
  for (const secret of ["", undefined]) {
    const asked = request("GET", "cron", undefined, { authorization: `Bearer ${secret}` });
    // `undefined` would fall back to the environment, which tests run without.
    expect((await handleDailyErase(asked, secret, backend(null))).status).toBe(401);
  }
});

describe("links", () => {
  test("are given for each copy, and only for photos that are there", async () => {
    await add("ada", ID);
    const { links: small } = await links("ada", [ID.toUpperCase(), OTHER_ID]);
    expect(Object.keys(small!)).toEqual([ID]);
    expect(small![ID].url).toEndWith("/small");
    expect((await links("ada", [ID], "full")).links![ID].url).toEndWith("/full");
    expect((await links("ada", [])).links).toEqual({});
  });

  test("refuses a request that is not one", async () => {
    for (const [ids, copy] of [[ID, "small"], [["7"], "small"], [[1], "small"], [[ID], "original"], [Array(101).fill(ID), "small"]]) {
      expect(await links("ada", ids, copy)).toMatchObject({ status: 400, error: "invalid_request" });
    }
  });
});

describe("two people", () => {
  // Everything one person can do with an ID, and everything they can see come of it.
  const useId = async (id: string) => {
    const steps = [
      await links("grace", [id], "full"),
      await move("grace", id, { place: 2, version: 1 }),
      await ask("grace", id, { entryId: ENTRY }),
      await read("grace"),
      await remove("grace", id),
      await links("grace", [id]),
      await ask("grace", id, { entryId: ENTRY }),
      await read("grace"),
    ];
    return JSON.parse(JSON.stringify(steps).replaceAll(id, "ID").replace(/"deletedAt":"[^"]*"/g, '"at":""'));
  };

  test("a photo that is someone else's is exactly like one nobody has", async () => {
    const photo = await add("ada", ID);
    const theirs = await useId(ID);
    expect(theirs.map((step: Reply) => step.status)).toEqual([200, 404, 404, 200, 200, 200, 410, 200]);
    expect((await read("ada")).photos).toEqual([photo]);
    expect(bucket.stored.size).toBe(2);

    await db.delete(photos).where(eq(photos.ownerId, "grace"));
    await db.delete(changeCounters).where(eq(changeCounters.ownerId, "grace"));
    expect(await useId(OTHER_ID)).toEqual(theirs);
  });

  test("the same ID can be a photo of each, with files of its own", async () => {
    await saveEntry("grace", ENTRY);
    await add("ada", ID);
    await add("grace", ID);
    expect(bucket.stored.size).toBe(4);
    await remove("grace", ID);
    expect([...bucket.stored.keys()]).toEqual([`ada/${ID}/full`, `ada/${ID}/small`]);
  });

  test("nobody signed in gets nothing, and neither does a request meant for someone else", async () => {
    for (const answer of [await ask(null, ID), await read(null), await remove(null, ID), await links(null, [ID]), await move(null, ID, {})]) {
      expect(answer).toMatchObject({ status: 401, error: "signed_out" });
    }
    expect(await ask("ada", ID, {}, { "kairoscope-user": "grace" })).toMatchObject({ status: 403, error: "another_person" });
    expect(await ask("ada", ID, {}, { origin: "https://example.com" })).toMatchObject({ status: 403, error: "another_site" });
    expect(await db.select().from(photos)).toEqual([]);
  });
});

test("photos come in pages, with none missing or twice", async () => {
  await db.execute(sql`insert into photos
    (owner_id, id, stage, entry_id, place, type, bytes, width, height, version, changed_at, created_at, links_until)
    select 'ada', gen_random_uuid(), 'kept', ${ENTRY}::uuid, n, 'image/jpeg', 1, 1, 1, n, now(), now(), now()
    from generate_series(1, ${PAGE_ROWS * 2}::int) n`);
  await db.update(changeCounters).set({ last: PAGE_ROWS * 2 });
  const pages: Page[] = [];
  do pages.push(await read("ada", pages.at(-1)?.next));
  while (pages.at(-1)!.more);
  expect(pages.map((page) => page.photos.length)).toEqual([PAGE_ROWS, PAGE_ROWS]);
  expect(pages.flatMap((page) => page.photos.map((photo) => photo.place))).toEqual(
    Array.from({ length: PAGE_ROWS * 2 }, (_, index) => index + 1),
  );
  expect(await read("ada", String(PAGE_ROWS * 2 + 1))).toMatchObject({ status: 400, error: "bad_since" });
});

test("a failure is logged without anything of the person's", async () => {
  const lines: string[] = [];
  errors.mockImplementation((...parts: unknown[]) => void lines.push(Bun.inspect(parts)));
  await db.execute("alter table photos rename to photos_away");
  try {
    expect((await ask("ada", ID)).status).toBe(503);
    expect((await removeEntry("ada", ENTRY)).status).toBe(503);
  } finally {
    await db.execute("alter table photos_away rename to photos");
  }
  // Neither half of that deletion happened.
  expect((await db.select().from(entries))[0].deleted).toBe(false);
  expect(lines).toHaveLength(2);
  for (const secret of [ID, ENTRY, "2009", "ada"]) expect(lines.join("\n")).not.toContain(secret);
});
