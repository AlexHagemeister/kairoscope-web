// How screens add, show, and delete photos. It speaks the API in api/v1/API.md.
// The full-size file goes to storage as the person picked it, unchanged.

import {
  MAX_PHOTO_BYTES, PHOTO_PROBLEMS,
  type DeletedPhoto, type Photo, type PhotoCopy, type PhotoFacts,
} from "@/core/photo";
import { justTaken, readPhotoFile, type PhotoFileInfo } from "@/core/photo/file";
import { aloneIdOf, hashOf, photoIdOf, printOf, type Sha256 } from "@/core/photo/identity";
import type { GivenDate } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";
import { createAsk, refusal, unavailable, unreachable, type Answer, type Send } from "./api-client";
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

/** A photo the person picked, on its way to an entry. */
export interface Outgoing {
  id: string;
  entryId: string;
  place: number;
  file: Blob;
}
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

/** The error of an `add` that its signal ended. */
export const STOPPED = "stopped";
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

/** When the photos were taken that came straight from the camera. Their files do not say. */
const fromCamera = new WeakMap<Blob, GivenDate>();
/** Tell it what was picked before looking at any of it. `opened` is when the picker was. */
export function notePicked(files: readonly File[], opened: number) {
  const taken = justTaken(files, opened, intlZones.viewer);
  if (taken) fromCamera.set(files[0], taken);
}

export type PhotosClient = ReturnType<typeof createPhotosClient>;

export function createPhotosClient({
  userId,
  fetch: request,
  sendFile = sendByXhr,
  shrink: makeSmall = shrink,
}: PhotosClientOptions) {
  const ask = createAsk(userId, request);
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
      const { type, isVideo, ...said } = await readPhotoFile(bytesOf(file));
      if (!type) return isVideo ? refusal("video", "No videos yet.") : refusal("photo_type_unknown", PHOTO_PROBLEMS.photo_type_unknown);
      const taken = said.taken ?? (type === "image/jpeg" ? fromCamera.get(file) : undefined);
      return { ok: true, ...said, ...(taken && { taken }), type, print: await printOf(bytesOf(file), file.size, sha256) };
    } catch {
      return unreadable();
    }
  }

  const hashes = new WeakMap<Blob, Promise<string>>();
  /** Of the whole file. Null when it cannot be read, such as when the phone has let go of it. */
  const hash = (file: Blob) => once(hashes, file, () => inLine(() => hashOf(bytesOf(file), file.size, sha256)), () => true).catch(() => null);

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

  async function send(work: Outgoing, onProgress: OnProgress, signal: AbortSignal): Promise<Answer<{ photo: Photo }>> {
    const ready = await look(work.file);
    if (!ready.ok) return ready;
    const { facts, small } = ready;
    const files = { full: work.file, small };
    const all = files.full.size + small.size;

    let refusals = 0;
    for (let round = 0; round < ROUNDS; round++) {
      if (signal.aborted) return unreachable();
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
        // The phone may have let go of the file, and then trying again brings nothing.
        if (result === "failed") return (await isReadable(file)) ? unreachable() : unreadable();
        if (result === "busy") return unavailable();
        // The first may be a link that ran out. Each try sends the whole photo, so there is no third.
        if (result === "refused" && ++refusals > 1) return refusal(NOT_STORED, "Photos cannot be stored right now.");
        if (result === "refused") break;
        done += file.size;
      }
    }
    return unavailable();
  }

  return {
    /** When a photo was taken and what shape it has, from its file's head. Quick enough for hundreds. */
    glance,
    /** Whether two files hold the same photo, byte for byte. */
    sameFile: async (a: Blob, b: Blob) => a === b || (a.size === b.size && (await hash(a)) !== null && (await hash(a)) === (await hash(b))),
    /**
     * The ID a photo has on an entry, or null when its file cannot be read. It is made from the file, so the
     * same photo picked again asks for the same one, and the server keeps one. `nth` is how many such IDs have been deleted.
     */
    async idFor(file: Blob, entryId: string, nth = 0): Promise<string | null> {
      const its = await hash(file);
      return its && photoIdOf(userId, entryId, its, nth, sha256);
    },
    /** The same for the entry of a photo that stands by itself. It takes only a glance. */
    aloneIdFor: ({ print }: Glance, nth = 0) => aloneIdOf(userId, print, nth, sha256),

    /** A few letters to know a file by on a later visit, when it is picked again. Null when it cannot be read. */
    async markOf(file: Blob): Promise<string | null> {
      const said = await glance(file);
      return said.ok ? (await aloneIdOf(userId, said.print, 0, sha256)).slice(0, 8) : null;
    },

    /** Reads a photo before it is added: when it was taken, and a small copy to show. Adding it then does not read it again. */
    look,

    /**
     * Adds a photo to an entry the server already has, under the ID from `idFor`, so one that is there already
     * is found and not added twice. `place` orders an entry's photos, lowest first: one more than the last to put
     * it at the end, or between two to put it there. After any failure ask again with the same ID, and what had
     * arrived is not sent twice. `signal` ends it with "stopped", unless it had arrived.
     */
    async add(photo: Outgoing, onProgress: OnProgress = () => {}, signal: AbortSignal = new AbortController().signal): Promise<Answer<{ photo: Photo }>> {
      const answer = await send(photo, (sent) => signal.aborted || onProgress(sent), signal);
      return !answer.ok && signal.aborted ? refusal(STOPPED, "Waiting to be added.") : answer;
    },

    /**
     * Drops an upload that is not finished, and what had arrived of it. A photo that is on the line stays, and
     * is the answer: only the server knows, since the answer that said so may have been lost.
     */
    giveUp: (id: string) => ask<{ deleted: DeletedPhoto | null; photo?: Photo }>("DELETE", `${pathOf(id)}/if-unfinished`, "deleted"),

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
const bytesOf = (file: Blob) => async (start: number, end: number) => new Uint8Array(await file.slice(start, end).arrayBuffer());
const isReadable = (file: Blob) => bytesOf(file)(0, 1).then(() => true, () => false);
const sha256: Sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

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
