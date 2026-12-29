// The album with the real clients and the real server code. Only the network and the bucket are made up.
import { afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { NOTHING_KNOWN, learn, type Entry, type Known } from "@/core/entry";
import type { EntryTiming } from "@/core/time";
import type { Db } from "@/server/db/client";
import { photos as photoRows, users } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { handleDelete, handleDeleteIfEmpty, handleSave } from "@/server/entries/handler";
import { handleAddPhoto, handleDeleteIfUnfinished, handleDeletePhoto, handlePhotoChanges } from "@/server/photos/handler";
import { testBucket } from "@/server/photos/test-files";
import { createEntriesClient, type PhoneStorage } from "../entries-client";
import { createPhotosClient } from "../photos-client";
import { createAlbum, type AlbumStore } from "./album";
import { bareEntriesOf } from "./person";
import { createTestClock } from "./test-clock";

let db: Db;
let bucket: ReturnType<typeof testBucket>;
beforeAll(async () => void (await emptyDatabase()), 60_000);
const clock = createTestClock();
/** Every album of this test. The next one empties the database, so by then nothing may be on its way there. */
const albums: AlbumStore[] = [];
afterEach(async () => {
  for (const one of albums.splice(0)) one.stop();
  await clock.stop();
});
beforeEach(async () => {
  clock.start();
  db = await emptyDatabase();
  bucket = testBucket();
  await db.insert(users).values({ id: "ada", name: "ada", email: "ada@example.com" });
});

type Fate = "ok" | "lost" | "answer lost" | Promise<unknown>;
const at = (year: number): EntryTiming => ({ start: { v: 1, from: { year }, about: false }, end: null });
/** A PNG of one size, told from the others by what it says. */
/** Taken in the summer of 2009, at noon and so many seconds. */
const dated = (second: string, says: string) => {
  const text = `II*\0\x08\0\0\0\x01\0\x69\x87\x04\0\x01\0\0\0\x1a\0\0\0\0\0\0\0\x01\0\x03\x90\x02\0\x14\0\0\0\x2c\0\0\0\0\0\0\x002009:06:14 12:00:${second}\0`;
  const png = `\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x04\0\0\0\x03\x08\x02\0\0\0crc.\0\0\0\x40eXIf${text}crc.`;
  return new Blob([Uint8Array.from(png, (char) => char.charCodeAt(0)), says.padEnd(100)]);
};
const picture = (says: string) => new Blob([Uint8Array.from("\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x04\0\0\0\x03", (char) => char.charCodeAt(0)), says.padEnd(100)]);
const soon = (ms = 60) => clock.pass(ms);
const memory = (): PhoneStorage => {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value), removeItem: (key) => void items.delete(key),
    key: (i) => [...items.keys()][i] ?? null, get length() { return items.size; },
  };
};

/** One page. `fate` says what the network does to each request, and the pages of a person share only the server. */
function page(storage = memory()) {
  const net = { fate: (() => "ok") as (method: string, path: string) => Fate, uploads: true, asked: [] as string[] };
  const backend = { who: async () => ({ id: "ada" }), db: () => db, files: () => bucket.files };
  async function fetch(path: string, init: RequestInit) {
    const [kind, id, only] = path.split("?")[0].split("/").slice(3);
    net.asked.push(`${init.method} ${kind}${only ? ` ${only}` : ""}`);
    const fate = net.fate(init.method!, `${kind}${only ? `/${only}` : ""}`);
    if (fate === "lost") throw new TypeError("Load failed");
    if (fate instanceof Promise) await clock.held(fate);
    const request = new Request(`https://kairoscope.test${path}`, init);
    const answer = await (kind === "entries"
      ? init.method === "PUT" ? handleSave(request, id, backend) : only ? handleDeleteIfEmpty(request, id, backend) : handleDelete(request, id, backend)
      : init.method === "GET" ? handlePhotoChanges(request, backend) : init.method === "PUT" ? handleAddPhoto(request, id, backend)
        : only ? handleDeleteIfUnfinished(request, id, backend) : handleDeletePhoto(request, id, backend));
    if (fate === "answer lost") throw new TypeError("Load failed");
    return answer;
  }
  const entries = createEntriesClient({ userId: "ada", storage, fetch });
  const photos = createPhotosClient({
    userId: "ada", fetch,
    sendFile: async (upload, file) => (net.uploads ? (bucket.put({ ...upload, method: "PUT" }, file.size), "sent") : "failed"),
    shrink: async () => ({ small: new Blob(["small"]), width: 4, height: 3 }),
  });
  let known: Known<Entry> = NOTHING_KNOWN;
  // As person.ts does.
  const bareEntries = clock.watched(bareEntriesOf(entries, ({ entry, deleted }) => {
    known = learn(known, entry ? [entry] : [], deleted ? [deleted] : []);
    if (deleted) album.entryGone(deleted.id);
  }, () => known));
  const album: AlbumStore = createAlbum({ userId: "ada", client: clock.watched(photos), bareEntries, storage, againMs: 20, hold: () => {}, whenFree: () => {} });
  albums.push(album);
  return { net, album, entries, photos, put: (file: Blob, year = 2009) => album.addBare([{ file, timing: at(year) }]) };
}
/** What anybody who opens the line sees: each photo, and the year it stands at. */
async function line() {
  const { photos, entries } = page();
  const news = await photos.changes();
  if (!news.ok) throw new Error(news.error);
  return Promise.all(news.photos.map(async ({ entryId }) => {
    // The same save as the one that made it brings the entry, whatever it says by now.
    const answer = await entries.placeBare(entryId, at(1));
    return answer.ok && typeof answer.entry.timing.start === "object" ? answer.entry.timing.start.from.year : null;
  }));
}

test("a photo another page has put there stays, when this one never heard of it and leaves it out", async () => {
  await page().put(picture("sky"));
  await soon();
  const late = page();
  // Only the answer is lost, or not even the request arrives: this page cannot tell.
  for (const fate of ["answer lost", "lost"] as const) {
    late.net.fate = (method, kind) => (method === "PUT" && kind === "photos" ? fate : "ok");
    await late.put(picture("sky"));
    await soon(30);
    late.album.stopSending();
    late.album.leaveOut();
    await soon();
    expect(await line()).toEqual([2009]);
    expect(bucket.stored.size).toBe(2);
  }
  // It has learned of it, and shows it.
  expect([...late.album.get().photos.values()].flat()).toHaveLength(1);
  // Signing out in the middle deletes nothing either.
  const leaving = page();
  let release = () => {};
  const slow = new Promise<void>((done) => (release = done));
  leaving.net.fate = (method, kind) => (method === "PUT" && kind === "photos" ? slow : "ok");
  await leaving.put(picture("sky"));
  await soon();
  expect(leaving.net.asked.at(-1)).toBe("PUT photos");
  leaving.album.stop();
  release();
  await soon();
  expect(await line()).toEqual([2009]);
});

test.each(["before the server has heard that", "while it is hearing that", "after it was heard"])("left out and picked again, %s: it goes up", async (when) => {
  const mine = page();
  mine.net.uploads = false;
  await mine.put(picture("sky"));
  await soon(30);
  let release = () => {};
  const slow = new Promise<void>((done) => (release = done));
  mine.net.fate = (method) => (method !== "DELETE" ? "ok" : when.startsWith("before") ? "lost" : when.startsWith("while") ? slow : "ok");
  mine.album.stopSending();
  mine.album.leaveOut();
  if (when.startsWith("after")) await soon();
  mine.net.uploads = true;
  await mine.put(picture("sky"));
  await soon(10);
  release();
  mine.net.fate = () => "ok";
  await soon(150);
  expect(mine.album.get().sending).toEqual([]);
  expect(await line()).toEqual([2009]);
});

test("one whose first IDs were all deleted somewhere else, unheard of here, gets the next one that is free", async () => {
  // A photo by itself takes another entry each time, and one on an entry another photo ID.
  for (let i = 0; i < 4; i++) {
    const other = page();
    await other.album.refresh();
    const [{ id }] = await other.put(picture("sky"));
    await soon(40);
    // Of every other one only the photo goes.
    const [photo] = other.album.get().photos.get(id) ?? (await other.photos.changes() as { photos: { id: string }[] }).photos;
    if (i % 2) await other.photos.remove(photo.id);
    else await other.entries.remove(id);
  }
  const mine = page();
  await mine.put(picture("sky"));
  await soon(100);
  expect(mine.album.get().sending).toEqual([]);
  expect(await line()).toEqual([2009]);
});

test("the last date they gave counts, and not that of a try that never finished", async () => {
  const closed = page();
  closed.net.uploads = false;
  await closed.put(picture("sky"), 2009);
  await soon(10);
  closed.album.stop();
  const mine = page();
  await mine.put(picture("sky"), 2012);
  await soon();
  expect(await line()).toEqual([2012]);
  // Once it is on the line its date is theirs, also for a page that has not read it.
  await page().put(picture("sky"), 1999);
  await soon();
  expect(await line()).toEqual([2012]);
});

test("the first photos on the line, whose IDs say nothing, are known again by when they were taken", async () => {
  const mine = page();
  const [sky, sea] = [dated("10", "sky"), dated("11", "sea")];
  const ENTRY = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11";
  await mine.entries.save(ENTRY, { name: "The coast", timing: at(2009) });
  await mine.photos.add({ id: crypto.randomUUID(), entryId: ENTRY, place: 1, file: sky });
  await mine.album.refresh();
  expect([...await mine.album.alreadyThere([sky])]).toEqual([sky]);
  // Picked again for that same entry.
  mine.album.add(ENTRY, [sky]);
  await soon();
  expect([mine.album.get().sending, (await line()).length]).toEqual([[], 1]);
  expect((await mine.album.alreadyThere([sea, new Blob([sky, "more"])])).size).toBe(0);
});

test("and without a time they go up again, since one that is there twice can be deleted, and one wrongly refused is never missed", async () => {
  const mine = page();
  const ENTRY = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11";
  await mine.entries.save(ENTRY, { name: "The coast", timing: at(2009) });
  await mine.photos.add({ id: crypto.randomUUID(), entryId: ENTRY, place: 1, file: picture("sky") });
  await mine.album.refresh();
  // As alike as can be, and another photo.
  expect((await mine.album.alreadyThere([picture("sea"), picture("sky")])).size).toBe(0);
  await mine.put(picture("sea"));
  await soon();
  expect((await line()).length).toBe(2);
});

test("left out, and picked again while its empty entry is being deleted: it goes to the next one", async () => {
  const mine = page();
  mine.net.uploads = false;
  const [{ id }] = await mine.put(picture("sky"));
  await soon(30);
  let release = () => {};
  const slow = new Promise<void>((done) => (release = done));
  mine.net.fate = (method, path) => (method === "DELETE" && path.startsWith("entries") ? slow : "ok");
  mine.album.stopSending();
  mine.album.leaveOut();
  await soon();
  expect(mine.net.asked.at(-1)).toBe("DELETE entries if-empty");
  // It goes on from the entry that is there, as far as anybody knows.
  expect((await mine.put(picture("sky")))[0].id).toBe(id);
  release();
  await soon(30);
  mine.net.uploads = true;
  mine.net.fate = () => "ok";
  await soon(150);
  expect([mine.album.get().sending, mine.album.get().lost]).toEqual([[], []]);
  expect(await line()).toEqual([2009]);
});

test("two pages send the same photo, and one leaves it out: the other brings it", async () => {
  const [one, two] = [page(), page()];
  one.net.uploads = two.net.uploads = false;
  await one.put(picture("sky"));
  await soon(30);
  const [{ id }] = await two.put(picture("sky"));
  await soon(10);
  // It waits for its next try, so nothing but the read tells it.
  two.album.stopSending();
  one.album.stopSending();
  one.album.leaveOut();
  await soon();
  // It hears of that from the server, as by the next read.
  two.album.entryGone(id);
  expect(two.album.get().sending).toHaveLength(1);
  two.net.uploads = true;
  two.album.goOn();
  await soon(150);
  expect([two.album.get().sending, two.album.get().lost]).toEqual([[], []]);
  expect(await line()).toEqual([2009]);
});

test("one left out after its entry was made leaves nothing behind", async () => {
  const mine = page();
  mine.net.uploads = false;
  const [{ id }] = await mine.put(picture("sky"));
  await soon(10);
  mine.album.drop(mine.album.get().sending[0].key);
  await soon();
  expect(mine.net.asked.filter((one) => one.startsWith("DELETE"))).toEqual(["DELETE photos if-unfinished", "DELETE entries if-empty"]);
  expect(await db.select().from(photoRows).where(eq(photoRows.entryId, id))).toEqual([]);
  expect((await mine.entries.placeBare(id, at(2009))).ok).toBe(false);
});
