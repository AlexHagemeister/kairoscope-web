// How screens add, show, and delete photos. It speaks the API in api/v1/API.md.
// The full-size file goes to storage as the person picked it, unchanged.

import {
  MAX_PHOTO_BYTES, PHOTO_PROBLEMS,
  type DeletedPhoto, type Photo, type PhotoCopy, type PhotoFacts,
} from "@/core/photo";
import { readPhotoFile, type PhotoFileInfo } from "@/core/photo/file";
import { aloneSeed, HASHED_PIECE, hexOf, idOf, photoSeed, printedParts } from "@/core/photo/identity";
import { createAsk, refusal, unavailable, unreachable, type Answer, type Failure, type Send } from "./api-client";
import { shrink, type Shrunk } from "./small-copy";

/** What the server asks for: one file, and where it goes. */
export interface Upload {
  copy: PhotoCopy;
  url: string;
  method: string;
  headers: Record<string, string>;
}
/**
 * - sent: it is there, from now or from an earlier try.
 * - refused: storage would not take it on this link, such as one that ran out.
 * - busy: it answered that it is having trouble.
 * - failed: no answer.
 */
export type SendResult = "sent" | "refused" | "busy" | "failed";
export type SendFile = (
  upload: Upload,
  file: Blob,
  onBytes: (sent: number) => void,
  signal: AbortSignal,
) => Promise<SendResult>;

/** A photo the person picked that the server does not have yet. It holds their file until it does. */
export interface Unsent {
  id: string;
  entryId: string;
  place: number;
  file: Blob;
}
/** A photo that failed stays in `unsent()`, to pass to `retry` or `discard`. */
export type AddAnswer = { ok: true; photo: Photo } | (Failure & { unsent: Unsent });
/** From 0 to 1, of everything there is to send. */
export type OnProgress = (sent: number) => void;

export interface PhotoChanges {
  photos: Photo[];
  deleted: DeletedPhoto[];
  /** Pass it to the next `changes` to hear only what is new. */
  next: string;
}
/** An address to load a photo from, until the time given (ISO 8601). */
export type PhotoLinks = Record<string, { url: string; until: string }>;

export interface PhotosClientOptions {
  /** Whose photos: `user.id` from /api/auth/get-session. Make a new client when that changes. */
  userId: string;
  fetch?: Send;
  sendFile?: SendFile;
  shrink?: (file: Blob) => Promise<Shrunk | null>;
}

/** The error of an `add` or `retry` that `discard` stopped, and of one that `pause` did. */
const DISCARDED = "discarded";
const PAUSED = "paused";
/** Storage said no, and to a new link too. It may be full. */
export const NOT_STORED = "not_stored";
/** The most links the server gives at once. */
const MOST_LINKS = 100;
/** Asking, sending, and asking again is two. The third is for a link that ran out meanwhile. */
const ROUNDS = 3;

/** What the head of a photo's file says of it. Reading that is quick, and opens nothing. */
export interface Glance extends Omit<PhotoFileInfo, "type" | "isVideo"> {
  type: NonNullable<PhotoFileInfo["type"]>;
  /** Tells it from other files, most likely. `sameFile` knows for certain. */
  print: string;
}

/** What a photo's own file says, and its small copy. */
export interface Look {
  facts: Omit<PhotoFacts, "entryId" | "place">;
  small: Blob;
}

/** What is known about a photo while it is being added. */
interface Work extends Unsent {
  /** Whether the server may have heard of it. */
  asked: boolean;
  /** Stops the try that is running. */
  stop?: AbortController;
}

export type PhotosClient = ReturnType<typeof createPhotosClient>;

export function createPhotosClient({
  userId,
  fetch: send,
  sendFile = sendByXhr,
  shrink: makeSmall = shrink,
}: PhotosClientOptions) {
  const ask = createAsk(userId, send);
  const waiting = new Map<string, Work>();
  const pathOf = (id: string) => `/api/v1/photos/${id}`;

  /** Kept for as long as the file is. What failed may work the next time. */
  function once<T>(known: WeakMap<Blob, Promise<T>>, file: Blob, make: () => Promise<T>, isGood: (made: T) => boolean): Promise<T> {
    let making = known.get(file);
    if (!making) {
      making = make();
      known.set(file, making);
      making.then((made) => isGood(made) || known.delete(file), () => known.delete(file));
    }
    return making;
  }

  const glanced = new WeakMap<Blob, Promise<Answer<Glance>>>();
  const glance = (file: Blob) => once(glanced, file, () => readHead(file), (answer) => answer.ok);
  async function readHead(file: Blob): Promise<Answer<Glance>> {
    if (file.size > MAX_PHOTO_BYTES) return refusal("photo_too_large", PHOTO_PROBLEMS.photo_too_large);
    try {
      const { type, isVideo, ...said } = await readPhotoFile((start, end) => bytesOf(file, start, end));
      if (!type) return isVideo ? refusal("video", "Videos do not go up yet.") : refusal("photo_type_unknown", PHOTO_PROBLEMS.photo_type_unknown);
      const parts = await Promise.all(printedParts(file.size).map(([start, end]) => bytesOf(file, start, end)));
      return { ok: true, ...said, type, print: `${file.size} ${hexOf(await digest(new Blob(parts)))}` };
    } catch {
      return unreadable();
    }
  }

  const hashes = new WeakMap<Blob, Promise<string>>();
  /** Of the whole file, a piece at a time, so that a large one is never in memory whole. */
  const hash = (file: Blob) => once(hashes, file, () => inLine(async () => {
    const pieces: Uint8Array<ArrayBuffer>[] = [];
    for (let at = 0; at < file.size; at += HASHED_PIECE) pieces.push(await digest(file.slice(at, at + HASHED_PIECE)));
    return hexOf(await digest(new Blob(pieces)));
  }), () => true);

  // One photo at a time: a few large ones open at once can use up a phone's memory.
  let line: Promise<unknown> = Promise.resolve();
  function inLine<T>(job: () => Promise<T>): Promise<T> {
    const turn = line.then(job);
    line = turn.catch(() => {});
    return turn;
  }

  /** So nothing opens a large photo twice. */
  const looked = new WeakMap<Blob, Promise<Answer<Look>>>();
  const look = (file: Blob) => once(looked, file, () => inLine(() => read(file)), (answer) => answer.ok);

  /** Reads what the server must know, from the file as it was picked. */
  async function read(file: Blob): Promise<Answer<Look>> {
    const said = await glance(file);
    if (!said.ok) return said;
    const shrunk = await makeSmall(file).catch(() => null);
    if (!shrunk) return unreadable();
    const { small, width, height } = shrunk;
    const { type, taken } = said;
    return { ok: true, facts: { ...(taken && { taken }), type, bytes: file.size, width, height }, small };
  }

  async function run(work: Work, onProgress: OnProgress, signal: AbortSignal): Promise<Answer<{ photo: Photo }>> {
    const ready = await look(work.file);
    if (!ready.ok) return ready;
    const { facts, small } = ready;
    const files = { full: work.file, small };
    const all = files.full.size + small.size;

    let refusals = 0;
    for (let round = 0; round < ROUNDS; round++) {
      if (signal.aborted) return unreachable();
      work.asked = true;
      const answer = await ask<{ photo?: Photo; uploads: Upload[] }>("PUT", pathOf(work.id), "uploads", {
        entryId: work.entryId,
        place: work.place,
        ...facts,
        smallBytes: small.size,
      });
      if (!answer.ok) return answer;
      if (answer.photo) {
        onProgress(1);
        return { ok: true, photo: answer.photo };
      }
      // What the server did not ask for is there already.
      let done = all - answer.uploads.reduce((sum, { copy }) => sum + files[copy].size, 0);
      onProgress(done / all);
      for (const upload of answer.uploads) {
        const file = files[upload.copy];
        const result = await sendFile(upload, file, (sent) => onProgress((done + Math.min(sent, file.size)) / all), signal);
        if (result === "failed") return unreachable();
        if (result === "busy") return unavailable();
        // The first may be a link that ran out. Each try sends the whole photo, so there is no third.
        if (result === "refused" && ++refusals > 1) return refusal(NOT_STORED, "Photos cannot be stored right now.");
        if (result === "refused") break;
        done += file.size;
      }
    }
    return unavailable();
  }

  async function attempt(work: Work, onProgress: OnProgress = () => {}): Promise<AddAnswer> {
    // A second try of the same photo takes over from the first.
    work.stop?.abort();
    const stop = (work.stop = new AbortController());
    waiting.set(work.id, work);
    const answer = await run(work, (sent) => stop.signal.aborted || onProgress(sent), stop.signal);
    // Whatever the network said last. `discard` decides what becomes of it now.
    if (stop.signal.reason === PAUSED && !answer.ok) return { ...refusal(PAUSED, "Waiting to be added."), unsent: work };
    if (stop.signal.reason === DISCARDED) return { ...refusal(DISCARDED, "That photo was not added."), unsent: work };
    if (answer.ok) waiting.delete(work.id);
    return answer.ok ? answer : { ...answer, unsent: work };
  }

  return {
    /** When a photo was taken and what shape it has, from its file's head. Quick enough for hundreds. */
    glance,
    /** Whether two files hold the same photo, byte for byte. */
    sameFile: async (a: Blob, b: Blob) => a === b || (a.size === b.size && (await hash(a)) === (await hash(b))),
    /**
     * The ID a photo has on an entry. It is made from the file, so the same photo picked again asks for
     * the same one, and the server keeps one. `nth` is how many such IDs have been deleted.
     */
    idFor: async (file: Blob, entryId: string, nth = 0) => idOf(await digest(new Blob([photoSeed(userId, entryId, await hash(file), nth)]))),
    /** The same for the entry of a photo that stands by itself. It takes only a glance. */
    aloneIdFor: async ({ print }: Glance, nth = 0) => idOf(await digest(new Blob([aloneSeed(userId, print, nth)]))),

    /** Reads a photo before it is added: when it was taken, and a small copy to show. Adding it then does not read it again. */
    look,

    /**
     * Adds a photo to an entry the server already has. `place` orders an entry's photos, lowest
     * first: one more than the last to put it at the end, or between two to put it there. After
     * any failure the photo stays in `unsent()` until `retry` adds it or `discard` drops it. That
     * lasts while the page is open, and what was half uploaded is cleaned up by the server. With the ID
     * from `idFor`, a photo that is there already is found and not added twice.
     */
    add: (file: Blob, entryId: string, place: number, onProgress?: OnProgress, id: string = crypto.randomUUID()): Promise<AddAnswer> =>
      attempt({ id, entryId, place, file, asked: false }, onProgress),

    /** Stops everything on its way, which stays in `unsent()`. Each `add` answers "paused". */
    pause() {
      for (const { stop } of waiting.values()) stop?.abort(PAUSED);
    },

    /** Tries a photo again. What already arrived is not sent twice. */
    retry: ({ id, entryId, place, file }: Unsent, onProgress?: OnProgress): Promise<AddAnswer> =>
      attempt(waiting.get(id) ?? { id, entryId, place, file, asked: true }, onProgress),

    /** What the person picked that is not kept yet, the ones being sent included. */
    unsent: (): Unsent[] => [...waiting.values()],

    /**
     * Drops a photo that is not kept yet, and stops sending it: its `add` answers "discarded". When
     * the server cannot be told, it stays in `unsent()`, because it may have arrived in full with
     * only the answer lost. Discard it again then. A retry can find it deleted already.
     */
    async discard({ id }: Unsent): Promise<Answer<object>> {
      const work = waiting.get(id);
      work?.stop?.abort(DISCARDED);
      if (work?.asked !== false) {
        const answer = await ask<{ deleted: DeletedPhoto }>("DELETE", pathOf(id), "deleted");
        if (!answer.ok) return answer;
      }
      waiting.delete(id);
      return { ok: true };
    },

    /** Deletes a photo for good, both its files included. */
    remove: (id: string) => ask<{ deleted: DeletedPhoto }>("DELETE", pathOf(id), "deleted"),

    /** Moves a photo among its entry's photos. */
    move: ({ id, version }: Photo, place: number) =>
      ask<{ photo: Photo }>("PATCH", pathOf(id), "photo", { place, version }),

    /**
     * Every photo, or what changed since the `next` of an earlier answer. Keep the copy with the
     * higher version, and what is deleted stays so. Show a photo only with its entry.
     */
    async changes(since?: string): Promise<Answer<PhotoChanges>> {
      const photos = new Map<string, Photo>();
      const deleted = new Map<string, DeletedPhoto>();
      let next = since;
      for (;;) {
        const query = next === undefined ? "" : `?since=${encodeURIComponent(next)}`;
        const page = await ask<PhotoChanges & { more: boolean }>("GET", `/api/v1/photos${query}`, "photos");
        if (!page.ok) return page;
        for (const photo of page.photos) photos.set(photo.id, photo);
        for (const gone of page.deleted) {
          photos.delete(gone.id);
          deleted.set(gone.id, gone);
        }
        next = page.next;
        if (!page.more) return { ok: true, photos: [...photos.values()], deleted: [...deleted.values()], next };
      }
    },

    /**
     * Addresses to load photos from, by ID. The line asks for "small" and nothing else: "full" is
     * for a photo someone opened. A photo that is gone is left out. An address changes every half
     * hour, and the browser then loads the photo again, so keep small copies by ID: they never change.
     */
    async links(copy: PhotoCopy, ids: string[]): Promise<Answer<{ links: PhotoLinks }>> {
      const links: PhotoLinks = {};
      for (let at = 0; at < ids.length; at += MOST_LINKS) {
        const some = ids.slice(at, at + MOST_LINKS);
        const answer = await ask<{ links: PhotoLinks }>("POST", "/api/v1/photos/links", "links", { copy, ids: some });
        if (!answer.ok) return answer;
        Object.assign(links, answer.links);
      }
      return { ok: true, links };
    },
  };
}

const unreadable = () => refusal("photo_unreadable", "That photo could not be read.");
const bytesOf = async (file: Blob, start: number, end: number) => new Uint8Array(await file.slice(start, end).arrayBuffer());
const digest = async (blob: Blob) => new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));

/** Longest with nothing moving, in ms. A slow upload is fine. A stuck one is not. */
const STALLED = 30_000;

/**
 * Restarts the clock of every upload on its way. They share one connection, which can hold one back
 * while another moves, so an upload is stuck only when none of them moves.
 */
const clocks = new Set<() => void>();

/** Not fetch, which cannot say how much has been sent. */
const sendByXhr: SendFile = (upload, file, onBytes, signal) =>
  new Promise((resolve) => {
    const request = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => request.abort();
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(stop, STALLED);
    };
    request.upload.onprogress = (event) => {
      for (const restart of clocks) restart();
      onBytes(event.loaded);
    };
    request.onloadend = () => {
      clearTimeout(timer);
      clocks.delete(wait);
      signal.removeEventListener("abort", stop);
      const { status } = request;
      // 412 means the file is there already. No answer has status 0.
      if (status === 412 || (status >= 200 && status < 300)) resolve("sent");
      else resolve(status === 0 ? "failed" : status >= 500 || status === 429 ? "busy" : "refused");
    };
    request.open(upload.method, upload.url);
    for (const [name, value] of Object.entries(upload.headers)) request.setRequestHeader(name, value);
    if (signal.aborted) return resolve("failed");
    signal.addEventListener("abort", stop);
    clocks.add(wait);
    wait();
    request.send(file);
  });
