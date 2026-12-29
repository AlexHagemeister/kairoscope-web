import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { handleSave } from "@/server/entries/handler";
import {
  handleAddPhoto, handleDeletePhoto, handleMovePhoto, handlePhotoChanges, handlePhotoLinks,
} from "@/server/photos/handler";
import { testBucket } from "@/server/photos/test-files";
import { createPhotosClient, type SendFile } from "./photos-client";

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
    : init.method === "PATCH" ? handleMovePhoto(request, id, backend())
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

describe("adding a photo", () => {
  test("sends the file as it was picked, and says how far it is", async () => {
    const photos = client();
    const steps: number[] = [];
    const file = picture();
    const { photo } = must(await photos.add(file, ENTRY, 1, (part) => steps.push(part)));
    expect(photo).toMatchObject({ entryId: ENTRY, place: 1, type: "image/png", bytes: file.size, width: 40, height: 30 });
    // The file has no date, and nothing else is passed off as one.
    expect(photo).not.toHaveProperty("taken");
    expect(steps[0]).toBe(0);
    expect(steps.at(-1)).toBe(1);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(photos.unsent()).toEqual([]);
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
    const { unsent, error } = lost(await photos.add(picture(), ENTRY, 1));
    expect(error).toBe("unreachable");
    expect(photos.unsent()).toEqual([unsent]);
    const { photo } = must(await photos.retry(unsent));
    expect(photo.id).toBe(unsent.id);
    expect(sent.sort()).toEqual(all);
    expect(shrunk).toBe(1);
    expect(photos.unsent()).toEqual([]);
    expect(must(await photos.changes()).photos).toHaveLength(1);
  });

  test("a link that ran out is replaced without asking the person", async () => {
    uploads = ["link ran out"];
    must(await client().add(picture(), ENTRY, 1));
    expect(sent).toEqual(["full", "small"]);
  });

  test("storage that refuses everything ends in an answer, not a loop", async () => {
    uploads = Array(20).fill("link ran out");
    expect(lost(await client().add(picture(), ENTRY, 1)).error).toBe("not_stored");
    // Each try sends the whole file.
    expect(uploads).toHaveLength(18);
  });

  test("something that is not a photo never leaves the phone", async () => {
    const photos = client();
    expect(lost(await photos.add(new Blob(["<svg/>"]), ENTRY, 1)).error).toBe("photo_type_unknown");
    readable = false;
    expect(lost(await photos.add(picture(), ENTRY, 1)).error).toBe("photo_unreadable");
    const large = Object.assign(picture(), {});
    Object.defineProperty(large, "size", { value: 100_000_001 });
    expect(lost(await photos.add(large, ENTRY, 1)).error).toBe("photo_too_large");
    expect(must(await photos.changes()).deleted).toEqual([]);
  });

  test("passes on what the server says", async () => {
    const failure = lost(await client().add(picture(), crypto.randomUUID(), 1));
    expect(failure).toMatchObject({ error: "no_entry", message: "That entry is not here." });
  });
});

describe("the same photo picked again", () => {
  const [one, other] = [picture(200_000), picture(200_001)];

  test("asks for the same ID, on any device, and another photo, person or entry for another", async () => {
    const [id, again] = await Promise.all([client().idFor(one, ENTRY), client().idFor(picture(200_000), ENTRY)]);
    expect(again).toBe(id);
    const bob = createPhotosClient({ userId: "bob", fetch: send });
    const others = await Promise.all([client().idFor(other, ENTRY), bob.idFor(one, ENTRY), client().idFor(one, crypto.randomUUID()), client().idFor(one, ENTRY, 1)]);
    expect(new Set([id, ...others]).size).toBe(5);
  });

  test("is there once, and nothing is sent the second time", async () => {
    const first = must(await client().add(one, ENTRY, 1, undefined, await client().idFor(one, ENTRY))).photo;
    sent = [];
    const second = must(await client().add(picture(200_000), ENTRY, 7, undefined, await client().idFor(one, ENTRY))).photo;
    expect(second).toEqual(first);
    expect(sent).toEqual([]);
    expect(must(await client().changes()).photos).toHaveLength(1);
  });

  test("goes on where a closed page was cut off", async () => {
    const id = await client().idFor(one, ENTRY);
    uploads = ["ok", "lost"];
    lost(await client().add(one, ENTRY, 1, undefined, id));
    // Another page, which knows nothing of the first.
    must(await client().add(one, ENTRY, 1, undefined, id));
    expect(sent).toEqual(["full", "small"]);
  });

  test("once deleted it can be put there again, under its next ID", async () => {
    const photos = client();
    const { photo } = must(await photos.add(one, ENTRY, 1, undefined, await photos.idFor(one, ENTRY)));
    must(await photos.remove(photo.id));
    expect(lost(await photos.add(one, ENTRY, 1, undefined, photo.id)).error).toBe("deleted");
    must(await photos.add(one, ENTRY, 1, undefined, await photos.idFor(one, ENTRY, 1)));
    expect(must(await photos.changes()).photos).toHaveLength(1);
  });

  test("two that differ only in the middle are told apart", async () => {
    const bytes = new Uint8Array(await one.arrayBuffer());
    bytes[60_000] ^= 1;
    const twin = new Blob([bytes]);
    const [a, b] = [must(await client().glance(one)), must(await client().glance(twin))];
    expect(a.print).toBe(b.print);
    expect(await client().sameFile(one, twin)).toBe(false);
    expect(await client().sameFile(one, new Blob([await one.arrayBuffer()]))).toBe(true);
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

test("pausing stops what is on its way, and it goes on from there", async () => {
  const photos = client();
  uploads = ["ok", "hangs"];
  const adding = photos.add(picture(), ENTRY, 1);
  while (sent.length === 0 || uploads.length > 0) await Bun.sleep(1);
  photos.pause();
  const { error, unsent } = lost(await adding);
  expect(error).toBe("paused");
  must(await photos.retry(unsent));
  expect(sent).toEqual(["full", "small"]);
  expect(must(await photos.changes()).deleted).toEqual([]);
});

describe("dropping a photo that is not kept", () => {
  test("stops the upload and erases what had arrived", async () => {
    const photos = client();
    uploads = ["ok", "hangs"];
    const adding = photos.add(picture(), ENTRY, 1);
    while (sent.length === 0 || uploads.length > 0) await Bun.sleep(1);
    must(await photos.discard(photos.unsent()[0]));
    expect(lost(await adding).error).toBe("discarded");
    expect(photos.unsent()).toEqual([]);
    expect(bucket.stored.size).toBe(0);
    expect(must(await photos.changes()).photos).toEqual([]);
  });

  test("when only the last answer was lost, takes back the photo that did arrive", async () => {
    const photos = client();
    network = ["ok", "answer lost", "lost"];
    const { unsent } = lost(await photos.add(picture(), ENTRY, 1));
    // The server cannot be told yet, so it is not forgotten.
    expect(lost(await photos.discard(unsent)).error).toBe("unreachable");
    expect(photos.unsent()).toEqual([unsent]);
    must(await photos.discard(unsent));
    expect(must(await photos.changes()).photos).toEqual([]);
    expect(bucket.stored.size).toBe(0);
  });

  test.each(["ok", "lost"] as const)("while the last answer is on its way, when the deletion is %s", async (deletion) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let puts = 0;
    const photos = client(async (path, init) => {
      const answer = await send(path, init);
      if (init.method === "PUT" && ++puts === 2) await held;
      return answer;
    });
    const adding = photos.add(picture(), ENTRY, 1);
    while (puts < 2) await Bun.sleep(1);
    network = [deletion];
    const [unsent] = photos.unsent();
    expect((await photos.discard(unsent)).ok).toBe(deletion === "ok");
    release();
    // The photo did arrive, but the person dropped it.
    expect(lost(await adding).error).toBe("discarded");
    expect(photos.unsent()).toHaveLength(deletion === "ok" ? 0 : 1);
    must(await photos.discard(unsent));
    expect(must(await photos.changes()).photos).toEqual([]);
  });

  test("one the server never heard of is just forgotten", async () => {
    const photos = client();
    readable = false;
    const { unsent } = lost(await photos.add(picture(), ENTRY, 1));
    network = ["lost"];
    must(await photos.discard(unsent));
    expect(photos.unsent()).toEqual([]);
  });
});

test("moving, linking, deleting, and hearing what changed", async () => {
  const photos = client();
  const { photo } = must(await photos.add(picture(), ENTRY, 1));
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
    for (const name of ["moves", "waits"]) void photos.add(picture(), ENTRY, 1).then((answer) => ended.push(`${name} ${answer.ok}`));
    while (Request.all.length < 2) await Bun.sleep(1);
    jest.useFakeTimers();
    // Their clocks start again, on the made-up time.
    const [moves] = Request.all;
    for (let second = 0; second < 100; second += 20) {
      moves.upload.onprogress!({ loaded: second });
      jest.advanceTimersByTime(20_000);
    }
    expect(photos.unsent().length).toBe(2);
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
