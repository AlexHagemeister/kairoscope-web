import { afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import type { Entry } from "@/core/entry";
import type { DeletedPhoto, Photo } from "@/core/photo";
import type { Db } from "@/server/db/client";
import { changeCounters, entries, photos, users } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { handleChanges, handleDelete, handleDeleteIfEmpty, handleSave } from "@/server/entries/handler";
import type { UploadLink } from "./files";
import {
  handleAddPhoto, handleDailyErase, handleDeleteIfUnfinished, handleDeletePhoto, handleChangePhoto, handlePhotoChanges, handlePhotoLinks,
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
  reply(await handleChangePhoto(request("PATCH", `photos/${id}`, body), id, backend(user)));
const remove = async (user: string | null, id: string) =>
  reply(await handleDeletePhoto(request("DELETE", `photos/${id}`), id, backend(user)));
const giveUp = async (user: string | null, id: string) =>
  reply<Omit<Reply, "deleted"> & { deleted?: DeletedPhoto | null }>(await handleDeleteIfUnfinished(request("DELETE", `photos/${id}/if-unfinished`), id, backend(user)));
const read = async (user: string | null, since?: string) =>
  reply<Page>(await handlePhotoChanges(request("GET", `photos${since === undefined ? "" : `?since=${since}`}`), backend(user)));
const links = async (user: string | null, ids: unknown, copy: unknown = "small") =>
  reply(await handlePhotoLinks(request("POST", "photos/links", { copy, ids }), backend(user)));
const daily = async (secret = SECRET) =>
  reply<{ status: number; abandoned?: number; done?: number; failed?: number }>(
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

test("an entry that is not deleted, since it was changed, keeps its photos and their files", async () => {
  const photo = await add("ada", ID);
  const at = (version: number) => handleDelete(request("DELETE", `entries/${ENTRY}?version=${version}`), ENTRY, backend("ada"));
  const refused = await reply<{ status: number; entry?: Entry }>(await at(0));
  expect(refused.status).toBe(409);
  expect((await read("ada")).photos).toEqual([photo]);
  expect(await rowOf(ID)).toMatchObject({ stage: "kept", filesToErase: false });
  expect((await at(refused.entry!.version)).status).toBe(200);
  expect((await read("ada")).photos).toEqual([]);
});

describe("deleting an entry by its version while a photo is on its way to it", () => {
  const at = async (version: number) =>
    reply<{ status: number; error?: string; entry?: Entry }>(await handleDelete(request("DELETE", `entries/${ENTRY}?version=${version}`), ENTRY, backend("ada")));
  const now = async () => (await at(0)).entry!.version;

  test.each([["whole", {}], ["as a link", { fullKept: false }]])("waits for it (%s), and the photo still arrives", async (_, change) => {
    const first = await ask("ada", ID, change);
    expect(await at(await now())).toMatchObject({ status: 409, error: "photo_expected" });
    expect(await rowOf(ID)).toMatchObject({ stage: "uploading", filesToErase: false });
    send(first);
    expect((await ask("ada", ID, change)).photo).toMatchObject({ id: ID });
    expect((await at(await now())).status).toBe(200);
  });
  test("does not wait for one that somebody gave up on, and its file goes", async () => {
    await ask("ada", ID);
    await db.execute(sql`update photos set links_until = clock_timestamp() - interval '1 second'`);
    expect((await at(await now())).status).toBe(200);
    expect(await rowOf(ID)).toMatchObject({ stage: "deleted" });
  });
  test("an older version is said first, and without a version it goes as before", async () => {
    await ask("ada", ID);
    expect(await at(0)).toMatchObject({ status: 409, error: "changed_elsewhere" });
    expect((await removeEntry("ada", ENTRY)).status).toBe(200);
    expect(await rowOf(ID)).toMatchObject({ stage: "deleted" });
  });
  test("a photo on its way to another entry, or of another person, holds up nothing", async () => {
    const other = "6c0d2b7a-3f4e-4f0b-8a53-9b1d7e5a2c44";
    await saveEntry("ada", other);
    await saveEntry("ben", ENTRY);
    await ask("ada", ID, { entryId: other });
    await ask("ben", ID);
    expect((await at(await now())).status).toBe(200);
  });
});

describe("adding a photo", () => {
  test("asks for both files, then keeps the photo as it was described", async () => {
    const first = await ask("ada", ID.toUpperCase());
    expect(first).toMatchObject({ status: 200, uploads: [{ copy: "full" }, { copy: "small" }] });
    expect(first).not.toHaveProperty("photo");
    expect(send(first)).toEqual([200, 200]);
    const { status, photo, uploads } = await ask("ada", ID);
    expect({ status, uploads }).toEqual({ status: 200, uploads: [] });
    expect(photo).toEqual({ ...facts, smallBytes: undefined, fullKept: true, id: ID, version: expect.any(Number), changedAt: expect.any(String) } as never);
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

describe("a photo that stays in the person's library", () => {
  const LIBRARY_ID = "B84E8479-475C-4727-A4A4-B77AA9980897:001:AbC/dEf+=";
  const linked = { fullKept: false, libraryId: LIBRARY_ID };
  const copiesOf = ({ uploads }: Reply) => uploads?.map(({ copy }) => copy);
  async function link(id: string, change: object = linked) {
    const first = await ask("ada", id, change);
    expect(copiesOf(first)).toEqual(["small"]);
    expect(send(first)).toEqual([200]);
    return (await ask("ada", id, change)).photo!;
  }
  const filesOf = (id: string) => [...bucket.stored.keys()].filter((key) => key.includes(id)).map((key) => key.split("/")[2]);
  /** Storage that fails for anything that has to do with a full-size file. */
  function refuseFull() {
    const { size, erase, uploadLink, downloadLink } = bucket.files;
    const unless = <A extends [{ copy: string }, ...unknown[]], R>(real: (...args: A) => Promise<R>) => async (...args: A) => {
      if (args[0].copy === "full") throw new Error("asked about a full file");
      return real(...args);
    };
    Object.assign(bucket.files, { size: unless(size), erase: unless(erase), uploadLink: unless(uploadLink), downloadLink: unless(downloadLink) });
  }

  test("is there with its small copy alone, and says where the photo is", async () => {
    refuseFull();
    const photo = await link(ID);
    expect(photo).toEqual({ ...facts, ...linked, smallBytes: undefined, id: ID, version: expect.any(Number), changedAt: expect.any(String) } as never);
    expect(filesOf(ID)).toEqual(["small"]);
    expect((await read("ada")).photos).toEqual([photo]);
    // The same again changes nothing, also without the link or with another place.
    expect((await ask("ada", ID, linked)).photo).toEqual(photo);
    expect((await ask("ada", ID, { fullKept: false, libraryId: "another", place: 9 })).photo).toEqual(photo);
    expect((await read("ada", String(photo.version))).photos).toEqual([]);
  });

  test("gives out no full-size file, and the others still do", async () => {
    await link(ID);
    await add("ada", OTHER_ID);
    expect(Object.keys((await links("ada", [ID, OTHER_ID])).links!).sort()).toEqual([ID, OTHER_ID].sort());
    expect(Object.keys((await links("ada", [ID, OTHER_ID], "full")).links!)).toEqual([OTHER_ID]);
  });

  test("can be linked later, and moved, each without the other", async () => {
    const photo = await link(ID, { fullKept: false });
    expect(photo).not.toHaveProperty("libraryId");
    const body = { libraryId: LIBRARY_ID, version: photo.version };
    const named = await move("ada", ID, body);
    expect(named).toMatchObject({ status: 200, photo: { libraryId: LIBRARY_ID, place: 1, fullKept: false } });
    expect(named.photo!.version).toBeGreaterThan(photo.version);
    // The same request again, and then a late one that says something else.
    expect(await move("ada", ID, body)).toEqual(named);
    for (const other of [{ libraryId: "another" }, { libraryId: LIBRARY_ID, place: 4 }]) {
      expect(await move("ada", ID, { ...other, version: photo.version })).toMatchObject({ status: 409, error: "changed_elsewhere", photo: named.photo });
    }
    expect((await read("ada", String(photo.version))).photos).toEqual([named.photo!]);
    const moved = await move("ada", ID, { place: 4, version: named.photo!.version });
    expect(moved.photo).toMatchObject({ place: 4, libraryId: LIBRARY_ID });
    expect((await move("ada", ID, { place: 5, libraryId: "another", version: moved.photo!.version })).photo).toMatchObject({ place: 5, libraryId: "another" });
  });

  test("a photo that is kept whole can have a link too", async () => {
    const photo = await add("ada", ID);
    expect((await move("ada", ID, { libraryId: LIBRARY_ID, version: photo.version })).photo).toEqual({ ...photo, libraryId: LIBRARY_ID, version: expect.any(Number), changedAt: expect.any(String) } as never);
  });

  test("a link is some text, and not too long", async () => {
    const { version } = await link(ID);
    for (const libraryId of [7, null, "", " ", "x".repeat(501), "a\0b", ["a"]]) {
      expect(await move("ada", ID, { libraryId, version })).toMatchObject({ status: 400, error: "invalid_request" });
    }
    for (const change of [{}, { fullKept: true }, { toString: 1 }]) {
      expect(await move("ada", ID, { ...change, version })).toMatchObject({ status: 400, error: "invalid_request" });
    }
  });

  test("deleting it leaves no link, and never waits for a full-size file", async () => {
    refuseFull();
    await link(ID);
    expect(await remove("ada", ID)).toMatchObject({ status: 200, deleted: { id: ID } });
    expect(bucket.stored.size).toBe(0);
    expect(await rowOf(ID)).toMatchObject({ stage: "deleted", libraryId: null, bytes: null });
    expect(Object.keys((await read("ada")).deleted[0]).sort()).toEqual(["deletedAt", "id"]);
    await later(2);
    expect(await daily()).toMatchObject({ status: 200, done: 1, failed: 0 });
    expect(errors).not.toHaveBeenCalled();
  });

  test("giving up on it, and nobody finishing it, erases what there is", async () => {
    refuseFull();
    send(await ask("ada", ID, linked));
    expect(await giveUp("ada", ID)).toMatchObject({ status: 200, deleted: { id: ID } });
    expect((await rowOf(ID)).libraryId).toBeNull();
    send(await ask("ada", OTHER_ID, linked));
    await later(2);
    expect(await daily()).toMatchObject({ status: 200, abandoned: 1, done: 2, failed: 0 });
    expect(bucket.stored.size).toBe(0);
    expect(await rowOf(OTHER_ID)).toBeUndefined();
  });

  test("an entry deletes it with the others, and their full-size files go", async () => {
    await link(ID);
    await add("ada", OTHER_ID);
    expect(bucket.stored.size).toBe(3);
    expect((await removeEntry("ada", ENTRY)).status).toBe(200);
    expect(bucket.stored.size).toBe(0);
    expect((await rowOf(ID)).libraryId).toBeNull();
  });

  test("a full-size file that is there all the same goes too, and nothing waits for it", async () => {
    await link(ID);
    // Code from before there were links asked for both files.
    bucket.stored.set(`ada/${ID}/full`, facts.bytes);
    await remove("ada", ID);
    expect(bucket.stored.size).toBe(0);
    await link(OTHER_ID);
    const { erase } = bucket.files;
    bucket.files.erase = (file) => (file.copy === "full" ? new Promise(() => {}) : erase(file));
    expect((await remove("ada", OTHER_ID)).status).toBe(200);
    await later(2);
    expect(await daily()).toMatchObject({ status: 200, done: 2, failed: 0 });
  });

  describe("that another device keeps whole", () => {
    test("is the one that is kept, whichever that is", async () => {
      const whole = await add("ada", ID);
      expect(await ask("ada", ID, linked)).toMatchObject({ status: 200, photo: whole, uploads: [] });
      const other = await link(OTHER_ID);
      expect(await ask("ada", OTHER_ID)).toMatchObject({ status: 200, photo: other, uploads: [] });
      expect(filesOf(OTHER_ID)).toEqual(["small"]);
    });

    test("becomes whole when that one comes while it is not finished", async () => {
      send(await ask("ada", ID, linked));
      const whole = await ask("ada", ID);
      expect(copiesOf(whole)).toEqual(["full"]);
      // From here on the full-size file may come, so it is not taken for a link again.
      expect(await ask("ada", ID, linked)).toMatchObject({ status: 409, error: "full_expected" });
      expect((await read("ada")).photos).toEqual([]);
      send(whole);
      expect((await ask("ada", ID)).photo).toMatchObject({ fullKept: true, libraryId: LIBRARY_ID });
      await remove("ada", ID);
      expect(bucket.stored.size).toBe(0);
    });

    test("is waited for: the same request again finds it whole, and ends nothing", async () => {
      const whole = await ask("ada", ID);
      bucket.put(whole.uploads![0], facts.bytes);
      const before = await rowOf(ID);
      expect(await ask("ada", ID, linked)).toMatchObject({ status: 409, error: "full_expected" });
      expect(await rowOf(ID)).toEqual(before);
      // The other device goes on from where it was.
      const rest = await ask("ada", ID);
      expect(copiesOf(rest)).toEqual(["small"]);
      send(rest);
      const { photo } = await ask("ada", ID);
      expect(photo).toMatchObject({ fullKept: true });
      expect(await ask("ada", ID, linked)).toMatchObject({ status: 200, photo, uploads: [] });
    });

    test("is free again once that upload was cleaned up, however often it was asked for meanwhile", async () => {
      send(await ask("ada", ID));
      await later(2);
      // Asking does not keep the dead upload alive.
      expect(await ask("ada", ID, linked)).toMatchObject({ status: 409, error: "full_expected" });
      expect(await daily()).toMatchObject({ status: 200, abandoned: 1, done: 1 });
      expect(bucket.stored.size).toBe(0);
      expect(await link(ID)).toMatchObject({ id: ID, ...linked });
    });

    test("is never kept as whole by a request that did not look for the full-size file", async () => {
      send(await ask("ada", ID, linked));
      const { size } = bucket.files;
      // The other device asks between this one's look at the files and its keeping the photo.
      bucket.files.size = async (file) => {
        bucket.files.size = size;
        const there = await size(file);
        await ask("ada", ID);
        return there;
      };
      expect(await ask("ada", ID, linked)).toMatchObject({ status: 503, error: "unavailable" });
      expect(await rowOf(ID)).toMatchObject({ stage: "uploading", fullKept: true });
    });
  });

  test("is nobody else's", async () => {
    const photo = await link(ID);
    expect(await move("grace", ID, { libraryId: "hers", version: photo.version })).toMatchObject({ status: 404, error: "no_photo" });
    expect((await links("grace", [ID])).links).toEqual({});
    expect((await read("grace")).photos).toEqual([]);
    expect(await move(null, ID, { libraryId: "hers", version: photo.version })).toMatchObject({ status: 401 });
    expect((await read("ada")).photos).toEqual([photo]);
  });
});

describe("giving up on an upload", () => {
  test("never deletes a photo that is kept, whoever finished it, and says so", async () => {
    const photo = await add("ada", ID);
    const { next } = await read("ada");
    expect(await giveUp("ada", ID.toUpperCase())).toEqual({ status: 200, deleted: null, photo });
    expect(bucket.stored.size).toBe(2);
    expect(await read("ada", next)).toMatchObject({ photos: [], deleted: [] });
    expect(Object.keys((await links("ada", [ID])).links!)).toEqual([ID]);
  });

  test("deletes one that is not finished, with what had arrived, and its ID stays used", async () => {
    send(await ask("ada", ID));
    const gone = await giveUp("ada", ID);
    expect(gone).toMatchObject({ status: 200, deleted: { id: ID } });
    expect(gone).not.toHaveProperty("photo");
    expect(bucket.stored.size).toBe(0);
    expect((await read("ada")).deleted).toEqual([gone.deleted!]);
    expect(await giveUp("ada", ID)).toEqual(gone);
    // The last request of that upload comes late, and says what is deleted.
    expect(await ask("ada", ID)).toMatchObject({ status: 410, error: "deleted", id: ID });
  });

  test("one whose first request is still on its way cannot come late", async () => {
    expect(await giveUp("ada", ID)).toMatchObject({ deleted: { id: ID } });
    expect(await ask("ada", ID)).toMatchObject({ status: 410, id: ID });
  });

  test("reaches only their own, and takes only an ID", async () => {
    await ask("ada", ID);
    expect(await giveUp("grace", ID)).toMatchObject({ deleted: { id: ID } });
    expect((await rowOf(ID))).toMatchObject({ stage: "uploading" });
    expect(await giveUp("ada", "7")).toMatchObject({ status: 400 });
    expect(await giveUp(null, ID)).toMatchObject({ status: 401 });
  });

  test("a photo refused because its entry is deleted names the entry", async () => {
    await removeEntry("ada", ENTRY);
    expect(await ask("ada", ID)).toMatchObject({ status: 410, error: "deleted", id: ENTRY });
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
  beforeEach(async () => void (await save("ada", BARE, { name: "" })));

  const ifEmpty = async (user: string, id: string) =>
    reply<{ status: number; deleted: { id: string } | null; entry?: Entry }>(await handleDeleteIfEmpty(request("DELETE", `entries/${id}/if-empty`), id, backend(user)));

  test("can be deleted on the condition that it is empty, and not while it has a photo, kept or on its way", async () => {
    await ask("ada", ID, bare);
    expect(await ifEmpty("ada", BARE)).toMatchObject({ status: 200, deleted: null, entry: { id: BARE } });
    await add("ada", ID, bare);
    expect(await ifEmpty("ada", BARE)).toMatchObject({ deleted: null, entry: { id: BARE } });
    // Deleting its last photo leaves it, for whoever did so to clear up.
    await remove("ada", ID);
    expect((await entriesOf("ada")).entries).toHaveLength(2);
    const gone = await ifEmpty("ada", BARE);
    expect(gone).toMatchObject({ status: 200, deleted: { id: BARE } });
    expect(gone).not.toHaveProperty("entry");
    expect(await ifEmpty("ada", BARE)).toEqual(gone);
    expect(await entriesOf("ada")).toMatchObject({ entries: [{ id: ENTRY }], deleted: [gone.deleted!] });
    expect(await ask("ada", crypto.randomUUID(), bare)).toMatchObject({ status: 410 });
  });

  test("stays once it says something, in a name or in words", async () => {
    for (const body of [{ name: "Rain" }, { name: "", words: "Rain" }]) {
      const id = crypto.randomUUID();
      const { entry } = await save("ada", id, body);
      expect(await ifEmpty("ada", id)).toEqual({ status: 200, deleted: null, entry: entry! });
    }
    expect((await entriesOf("ada")).deleted).toEqual([]);
  });

  test("that was never saved cannot come late, and a wrong ID is refused", async () => {
    const id = crypto.randomUUID();
    expect(await ifEmpty("ada", id)).toMatchObject({ deleted: { id } });
    expect(await save("ada", id, { name: "" })).toMatchObject({ status: 410 });
    expect(await ifEmpty("ada", "x")).toMatchObject({ status: 400 });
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
    await ifEmpty("ada", BARE);
    expect((await entriesOf("grace")).entries).toMatchObject([{ id: BARE }]);
  });

  test("is never deleted by the daily run, however long its photo has not come", async () => {
    const waits = crypto.randomUUID();
    await save("ada", waits, { name: "" });
    await ask("ada", ID, { entryId: waits });
    await db.execute(sql`update entries set changed_at = changed_at - interval '90 days'`);
    await later(90);
    expect(await daily()).toMatchObject({ status: 200, abandoned: 1 });
    await daily();
    const { entries: left, deleted } = await entriesOf("ada");
    expect(left.map(({ id }) => id).sort()).toEqual([ENTRY, BARE, waits].sort());
    expect(deleted).toEqual([]);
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
    expect((await ask("ada", ID, { fullKept: false, libraryId: "IN-MY-LIBRARY" })).status).toBe(503);
    expect((await removeEntry("ada", ENTRY)).status).toBe(503);
  } finally {
    await db.execute("alter table photos_away rename to photos");
  }
  // Neither half of that deletion happened.
  expect((await db.select().from(entries))[0].deleted).toBe(false);
  expect(lines).toHaveLength(2);
  for (const secret of [ID, ENTRY, "2009", "ada", "IN-MY-LIBRARY"]) expect(lines.join("\n")).not.toContain(secret);
});
