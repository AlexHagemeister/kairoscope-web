import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { handleSave } from "@/server/entries/handler";
import {
  handleAddPhoto, handleDeleteIfUnfinished, handleDeletePhoto, handleChangePhoto, handlePhotoChanges, handlePhotoLinks,
} from "@/server/photos/handler";
import { testBucket } from "@/server/photos/test-files";
import { createPhotosClient, notePicked, type SendFile } from "./photos-client";

const ENTRY = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11";
/** Enough of a PNG to be one. */
const picture = (size = 1000) => new Blob(["\x89PNG\r\n\x1a\n", new Uint8Array(size)].map((part) =>
  typeof part === "string" ? Uint8Array.from(part, (char) => char.charCodeAt(0)) : part));

let db: Db;
let bucket: ReturnType<typeof testBucket>;
/** What happens to each request to the API, and to each file sent, in turn. */
let network: ("ok" | "lost" | "answer lost")[];
let uploads: ("ok" | "lost" | "answer lost" | "link ran out" | "hangs")[];
/** Every file that really went out. */
let sent: string[];
let shrunk: number;
let readable: boolean;
beforeEach(async () => {
  db = await emptyDatabase();
  bucket = testBucket();
  [network, uploads, sent, shrunk, readable] = [[], [], [], 0, true];
  await db.insert(users).values({ id: "ada", name: "ada", email: "ada@example.com" });
  const body = JSON.stringify({ name: "Rain", timing: { start: { v: 1, from: { year: 2009 }, about: true }, end: null } });
  const headers = { "content-type": "application/json" };
  await handleSave(new Request("https://kairoscope.test/", { method: "PUT", headers, body }), ENTRY, backend());
}, 60_000);

const backend = () => ({ who: async () => ({ id: "ada" }), db: () => db, files: () => bucket.files });

// The real server and a bucket that behaves like the real one. Only the network is made up.
async function send(path: string, init: RequestInit): Promise<Response> {
  const fate = network.shift() ?? "ok";
  if (fate === "lost") throw new TypeError("Load failed");
  const request = new Request(`https://kairoscope.test${path}`, init);
  const id = new URL(request.url).pathname.split("/")[4];
  const answer = await (
    init.method === "GET" ? handlePhotoChanges(request, backend())
    : init.method === "POST" ? handlePhotoLinks(request, backend())
    : init.method === "PUT" ? handleAddPhoto(request, id, backend())
    : init.method === "PATCH" ? handleChangePhoto(request, id, backend())
    : path.endsWith("/if-unfinished") ? handleDeleteIfUnfinished(request, id, backend())
    : handleDeletePhoto(request, id, backend()));
  if (fate === "answer lost") throw new TypeError("Load failed");
  return answer;
}
const sendFile: SendFile = async (upload, file, onBytes, signal) => {
  const fate = uploads.shift() ?? "ok";
  if (fate === "lost") return "failed";
  if (fate === "link ran out") return "refused";
  onBytes(file.size / 2);
  if (fate === "hangs") {
    await new Promise((resolve) => signal.addEventListener("abort", resolve));
    return "failed";
  }
  sent.push(upload.copy);
  const status = bucket.put({ ...upload, method: "PUT" }, file.size);
  if (fate === "answer lost") return "failed";
  onBytes(file.size);
  return status === 200 || status === 412 ? "sent" : "refused";
};
const client = (fetch = send) =>
  createPhotosClient({
    userId: "ada", fetch, sendFile,
    shrink: async () => {
      shrunk += 1;
      return readable ? { small: new Blob(["small"]), width: 40, height: 30 } : null;
    },
  });
const must = <T extends { ok: boolean }>(answer: T) => {
  if (!answer.ok) throw new Error(JSON.stringify(answer));
  return answer as Extract<T, { ok: true }>;
};
const lost = <T extends { ok: boolean }>(answer: T) => {
  if (answer.ok) throw new Error("Expected a failure");
  return answer as Extract<T, { ok: false }>;
};

/** One photo to add, under an ID of its own. */
const one = (file: Blob, { entryId = ENTRY, place = 1, id = crypto.randomUUID() as string } = {}) => ({ id, entryId, place, file });
const idFor = async (file: Blob, entryId = ENTRY, nth = 0) => (await client().idFor(file, entryId, nth))!;

describe("adding a photo", () => {
  test("sends the file as it was picked, and says how far it is", async () => {
    const photos = client();
    const steps: number[] = [];
    const file = picture();
    const { photo } = must(await photos.add(one(file), (part) => steps.push(part)));
    expect(photo).toMatchObject({ entryId: ENTRY, place: 1, type: "image/png", bytes: file.size, width: 40, height: 30 });
    // The file has no date, and nothing else is passed off as one.
    expect(photo).not.toHaveProperty("taken");
    expect(steps[0]).toBe(0);
    expect(steps.at(-1)).toBe(1);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(must(await photos.changes()).photos).toEqual([photo]);
  });

  // Every place the network can fail, one at a time.
  test.each<[string, typeof network, typeof uploads, string[]]>([
    ["the first request is lost", ["lost"], [], ["full", "small"]],
    ["its answer is lost", ["answer lost"], [], ["full", "small"]],
    ["the photo is cut off", [], ["lost"], ["full", "small"]],
    ["only storage's answer is lost", [], ["answer lost"], ["full", "small"]],
    ["the small copy is cut off", [], ["ok", "lost"], ["full", "small"]],
    ["the last request is lost", ["ok", "lost"], [], ["full", "small"]],
    ["the last answer is lost", ["ok", "answer lost"], [], ["full", "small"]],
  ])("when %s, the photo is kept, and a retry sends only what is missing", async (_, requests, files, all) => {
    const photos = client();
    [network, uploads] = [requests, files];
    const picked = one(picture());
    expect(lost(await photos.add(picked)).error).toBe("unreachable");
    const { photo } = must(await photos.add(picked));
    expect(photo.id).toBe(picked.id);
    expect(sent.sort()).toEqual(all);
    expect(shrunk).toBe(1);
    expect(must(await photos.changes()).photos).toHaveLength(1);
  });

  test("a link that ran out is replaced without asking the person", async () => {
    uploads = ["link ran out"];
    must(await client().add(one(picture())));
    expect(sent).toEqual(["full", "small"]);
  });

  test("storage that refuses everything ends in an answer, not a loop", async () => {
    uploads = Array(20).fill("link ran out");
    expect(lost(await client().add(one(picture()))).error).toBe("not_stored");
    // Each try sends the whole file.
    expect(uploads).toHaveLength(18);
  });

  test("something that is not a photo never leaves the phone", async () => {
    const photos = client();
    expect(lost(await photos.add(one(new Blob(["<svg/>"])))).error).toBe("photo_type_unknown");
    readable = false;
    expect(lost(await photos.add(one(picture()))).error).toBe("photo_unreadable");
    const large = Object.assign(picture(), {});
    Object.defineProperty(large, "size", { value: 100_000_001 });
    expect(lost(await photos.add(one(large))).error).toBe("photo_too_large");
    expect(must(await photos.changes()).deleted).toEqual([]);
  });

  test("a file the phone has let go of on the way is told as that, and not as a lost connection", async () => {
    const file = picture();
    const photos = client();
    must(await photos.look(file));
    must(await photos.glance(file));
    uploads = ["lost"];
    Object.assign(file, { slice: () => ({ arrayBuffer: async () => { throw new DOMException("gone", "NotReadableError"); } }) });
    expect(lost(await photos.add(one(file))).error).toBe("photo_unreadable");
    expect(await photos.idFor(file, ENTRY)).toBeNull();
  });

  test("passes on what the server says", async () => {
    const failure = lost(await client().add(one(picture(), { entryId: crypto.randomUUID() })));
    expect(failure).toMatchObject({ error: "no_entry", message: "That entry is not here." });
  });
});

describe("the same photo picked again", () => {
  const [sky, other] = [picture(200_000), picture(200_001)];

  test("asks for the same ID, on any device, and another photo, person or entry for another", async () => {
    const id = await idFor(sky);
    expect(await idFor(picture(200_000))).toBe(id);
    const bob = createPhotosClient({ userId: "bob", fetch: send });
    const others = await Promise.all([idFor(other), bob.idFor(sky, ENTRY), idFor(sky, crypto.randomUUID()), idFor(sky, ENTRY, 1)]);
    expect(new Set([id, ...others]).size).toBe(5);
  });

  test("is there once, and nothing is sent the second time", async () => {
    const id = await idFor(sky);
    const first = must(await client().add(one(sky, { id }))).photo;
    sent = [];
    const second = must(await client().add(one(picture(200_000), { id, place: 7 }))).photo;
    expect(second).toEqual(first);
    expect(sent).toEqual([]);
    expect(must(await client().changes()).photos).toHaveLength(1);
  });

  test("goes on where a closed page was cut off", async () => {
    const id = await idFor(sky);
    uploads = ["ok", "lost"];
    lost(await client().add(one(sky, { id })));
    // Another page, which knows nothing of the first.
    must(await client().add(one(sky, { id })));
    expect(sent).toEqual(["full", "small"]);
  });

  test("once deleted it can be put there again, under its next ID", async () => {
    const photos = client();
    const { photo } = must(await photos.add(one(sky, { id: await idFor(sky) })));
    must(await photos.remove(photo.id));
    expect(lost(await photos.add(one(sky, { id: photo.id })))).toMatchObject({ error: "deleted", id: photo.id });
    must(await photos.add(one(sky, { id: await idFor(sky, ENTRY, 1) })));
    expect(must(await photos.changes()).photos).toHaveLength(1);
  });

  test("two that differ only in the middle are told apart", async () => {
    const bytes = new Uint8Array(await sky.arrayBuffer());
    bytes[60_000] ^= 1;
    const twin = new Blob([bytes]);
    const [a, b] = [must(await client().glance(sky)), must(await client().glance(twin))];
    expect(a.print).toBe(b.print);
    expect(await client().sameFile(sky, twin)).toBe(false);
    expect(await client().sameFile(sky, new Blob([await sky.arrayBuffer()]))).toBe(true);
  });

  test("a large file is read a piece at a time", async () => {
    const large = picture(9_000_000);
    const id = await client().idFor(large, ENTRY);
    let most = 0;
    const slice = Blob.prototype.slice;
    const watched = Object.assign(new Blob([large]), { slice(this: Blob, start: number, end: number) {
      most = Math.max(most, end - start);
      return slice.call(this, start, end);
    } });
    expect(await client().idFor(watched, ENTRY)).toBe(id);
    expect(most).toBe(4_000_000);
  });
});

test("a glance says when and what shape, and opens nothing", async () => {
  expect(must(await client().glance(picture()))).toMatchObject({ type: "image/png" });
  expect(shrunk).toBe(0);
  const video = new Blob([Uint8Array.from("\0\0\0\x14ftypqt  \0\0\0\0qt  ", (char) => char.charCodeAt(0))]);
  expect(lost(await client().glance(video)).error).toBe("video");
});

test("a photo just taken has its time for everyone who looks, and one saved earlier has none", async () => {
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xd9);
  const opened = Date.UTC(2026, 11, 31, 12);
  const file = (lastModified: number) => new File([jpeg], "image.jpg", { lastModified });
  const [snapped, saved] = [file(opened + 5000), file(opened - 60_000)];
  notePicked([snapped], opened);
  notePicked([saved], opened);
  for (const one of [client(), client()]) expect(must(await one.glance(snapped)).taken?.from).toMatchObject({ year: 2026, month: 12, day: 31, minute: 0 });
  expect(must(await client().glance(saved)).taken).toBeUndefined();
  // The camera makes only JPEGs, whatever a file is called.
  const png = new File([picture()], "image.jpg", { lastModified: opened + 5000 });
  notePicked([png], opened);
  expect(must(await client().glance(png)).taken).toBeUndefined();
});

test("stopping ends what is on its way, and it goes on from there", async () => {
  const photos = client();
  uploads = ["ok", "hangs"];
  const [stop, picked] = [new AbortController(), one(picture())];
  const adding = photos.add(picked, undefined, stop.signal);
  while (sent.length === 0 || uploads.length > 0) await Bun.sleep(1);
  stop.abort();
  expect(lost(await adding).error).toBe("stopped");
  must(await photos.add(picked));
  expect(sent).toEqual(["full", "small"]);
  expect(must(await photos.changes()).deleted).toEqual([]);
});

describe("giving up on a photo", () => {
  test("erases what had arrived", async () => {
    const photos = client();
    uploads = ["ok", "lost"];
    const picked = one(picture());
    lost(await photos.add(picked));
    expect(bucket.stored.size).toBe(1);
    expect(must(await photos.giveUp(picked.id)).deleted).toMatchObject({ id: picked.id });
    expect(bucket.stored.size).toBe(0);
    expect(must(await photos.changes()).photos).toEqual([]);
  });

  test("leaves one that is on the line, also when only the answer that said so was lost", async () => {
    const photos = client();
    network = ["ok", "answer lost"];
    const picked = one(picture());
    lost(await photos.add(picked));
    const { deleted, photo } = must(await photos.giveUp(picked.id));
    expect([deleted, photo?.id]).toEqual([null, picked.id]);
    expect(must(await photos.changes()).photos).toEqual([photo!]);
    expect(bucket.stored.size).toBe(2);
  });
});

test("moving, linking, deleting, and hearing what changed", async () => {
  const photos = client();
  const { photo } = must(await photos.add(one(picture())));
  const start = must(await photos.changes());
  const moved = must(await photos.move(photo, 2)).photo;
  expect(lost(await photos.move(photo, 3))).toMatchObject({ error: "changed_elsewhere", photo: moved });
  const many = [photo.id, ...Array.from({ length: 150 }, () => crypto.randomUUID())];
  expect(Object.keys(must(await photos.links("small", many)).links)).toEqual([photo.id]);
  must(await photos.remove(photo.id));
  expect(must(await photos.changes(start.next))).toMatchObject({ photos: [], deleted: [{ id: photo.id }] });
});

describe("an upload with nothing moving", () => {
  /** The phone's own request, moved along by hand. */
  class Request {
    static all: Request[] = [];
    upload: { onprogress?: (event: { loaded: number }) => void } = {};
    onloadend = () => {};
    status = 0;
    open() {}
    setRequestHeader() {}
    send() {
      Request.all.push(this);
    }
    abort() {
      this.onloadend();
    }
  }
  const real = globalThis.XMLHttpRequest;
  afterEach(() => {
    globalThis.XMLHttpRequest = real;
    jest.useRealTimers();
  });

  test("is given up on after 30 seconds, but not while another one holds up the line", async () => {
    globalThis.XMLHttpRequest = Request as unknown as typeof XMLHttpRequest;
    const uploads = [{ copy: "full", method: "PUT", url: "https://bucket.test/", headers: {} }];
    const photos = createPhotosClient({
      userId: "ada", fetch: async () => Response.json({ uploads }),
      shrink: async () => ({ small: new Blob(["small"]), width: 40, height: 30 }),
    });
    const ended: string[] = [];
    for (const name of ["moves", "waits"]) void photos.add(one(picture())).then((answer) => ended.push(`${name} ${answer.ok}`));
    while (Request.all.length < 2) await Bun.sleep(1);
    jest.useFakeTimers();
    // Their clocks start again, on the made-up time.
    const [moves] = Request.all;
    for (let second = 0; second < 100; second += 20) {
      moves.upload.onprogress!({ loaded: second });
      jest.advanceTimersByTime(20_000);
    }
    expect(ended).toEqual([]);
    const given: number[] = [];
    Request.all.forEach((one, i) => {
      const end = one.onloadend;
      one.onloadend = () => (given.push(i), end());
    });
    jest.advanceTimersByTime(9_000);
    expect(given).toEqual([]);
    jest.advanceTimersByTime(2_000);
    expect(given).toEqual([0, 1]);
    jest.useRealTimers();
    while (ended.length < 2) await Bun.sleep(1);
    expect(ended).toEqual(["moves false", "waits false"]);
  });
});
