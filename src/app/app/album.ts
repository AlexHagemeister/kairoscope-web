// A person's photos on this page: which entry has which, the ones still on their way, and the small
// copies that have been loaded. person.ts makes one for whoever is signed in, and stops it when they
// leave. Nothing of a photo stays on the phone after that.

import { isBare, learn, NOTHING_KNOWN, sameTiming, without, type Entry, type Known } from "@/core/entry";
import { isLinked, placeAfter, type Photo } from "@/core/photo";
import { isWorkedOut, looksLike } from "@/core/photo/identity";
import {
  arrived, begun as begunIn, cameBack, emptyBook, failed, goingOn, goneOn, left, missed, nextUp, queued, stopped as stoppedIn,
  type Book, type Going, type Miss, type Turn,
} from "@/core/photo/sending";
import type { EntryTiming, GivenDate } from "@/core/time";
import type { Answer } from "../api-client";
import { NOT_STORED, type OnProgress, type PhotosClient } from "../photos-client";

/** A photo on its way to an entry. */
export interface Sending {
  key: string;
  entryId: string;
  file: Blob;
  place: number;
  turn: Turn;
  /** Why it is not on its way, or null while it is or waits for its turn. */
  problem: string | null;
  /** What its file says, once its head has been read. Undefined when it says nothing. */
  facts?: { taken?: GivenDate; width: number; height: number };
  /** What it is known by on a later visit. */
  mark?: string;
  /** The server knows of it, so its entry is not empty. */
  known?: boolean;
  /**
   * For a photo by itself: when its entry is. That entry says nothing, and is made right before the
   * photo is sent, so that one whose photo cannot come is never made.
   */
  bare?: EntryTiming;
}

/** What a closed page cut off: photos that never reached this entry. */
export interface Lost {
  entryId: string;
  /** None when only the entry has to be looked at: it may be empty. */
  count: number;
  /** They were by themselves, so a photo that is there is one of them. */
  bare?: true;
  /** What they are known by when they are picked again, as far as that is known. So this can be fewer than there are. */
  marks?: string[];
}
/** In place of an entry's ID, for photos by themselves that never arrived and have left nothing behind. */
export const NO_ENTRY = "";

export interface Album {
  photos: ReadonlyMap<string, readonly Photo[]>;
  sending: readonly Sending[];
  /** How it goes with them, and with which: what stopped is said once nothing moves any more. */
  going: Going;
  about: readonly Sending[];
  /** What the last refusal was. */
  no: Miss | null;
  /** How much of each has been sent, from 0 to 1, by its key. Apart from the rest, since it changes all the time. */
  progress: ReadonlyMap<string, number>;
  /** What could not go up and was not said yet: why, as a code, for each file. */
  cannot: readonly string[];
  lost: readonly Lost[];
  /** Everything there is has been read once. */
  isRead: boolean;
  /** Those that arrived on this page, and the key each had on its way: to a person it is the same photo. */
  arrived: ReadonlyMap<string, string>;
  /** The entries of photos by themselves that are still on their way, and when each is. */
  bare: ReadonlyMap<string, EntryTiming>;
  /** The entries that have a photo still on its way, also one that stopped. */
  awaited: ReadonlySet<string>;
}

export const NO_ALBUM: Album = {
  photos: new Map(), sending: [], going: "on", about: [], no: null, progress: new Map(), cannot: [],
  lost: [], isRead: false, arrived: new Map(), bare: new Map(), awaited: new Set(),
};

/** What becomes of entries that are nothing but photos. Without this, no photo can be added by itself. */
export interface BareEntries {
  /** Makes it, or finds it made. With the version it has, it is given this date. */
  make(entryId: string, timing: EntryTiming, version?: number): Promise<Answer<{ entry: Entry }>>;
  /**
   * Deletes it if it is empty, which only the server can tell. Otherwise it is "kept", or "photo" when
   * a photo is all it has. That can be one a closed page was sending, which the server waits for a day.
   */
  drop(entryId: string): Promise<"gone" | "kept" | "photo" | "unreachable">;
  /** Something typed for it here is not saved yet. */
  hasDraft(entryId: string): boolean;
  /** What is known here of an entry: "free" when nothing is, "bare" when it says nothing. */
  stateOf(entryId: string): "free" | "bare" | "says" | "gone";
}

type Client = Pick<PhotosClient, "glance" | "sameFile" | "idFor" | "aloneIdFor" | "markOf" | "look" | "add" | "giveUp" | "remove" | "changes" | "links">;
type PhoneStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

interface Options {
  userId: string;
  client: Client;
  storage?: PhoneStorage;
  load?: (url: string, signal?: AbortSignal) => Promise<Blob>;
  hold?: Hold;
  whenFree?: WhenFree;
  againMs?: number;
  mostHeld?: number;
  /** What is known here is out of date, such as after a photo was refused because it or its entry is deleted. */
  onStale?: () => void;
  /** These were picked again, or are on the line already. What else says that they are missing can stop. */
  onSettled?: (marks: ReadonlySet<string>) => void;
  bareEntries?: BareEntries;
}

const COPY = { waits: "Waiting to be added.", notAdded: "That did not work." };

/** Worth another try without being asked: no answer came, or a no that may not last. */
const PASSING: Partial<Record<string, Miss>> = { unreachable: "silence", unavailable: "unavailable", [NOT_STORED]: "not_stored" };
/** The file's own fault, so there is nothing to try again. */
const UNREADABLE = ["photo_unreadable", "photo_type_unknown", "photo_too_large", "video"];
/** What was sent of each photo is told this often, and not for every piece. */
const PROGRESS_MS = 250;
/** Up to this many, the shape of a photo is worth opening it for when its file's head does not say. */
const FEW = 12;
/**
 * Small copies held at once. About 100 KB each, so up to 80 MB. Enough for a stack of hundreds to be looked through and
 * back without sending any of them twice.
 */
const MOST_HELD = 800;
/** Full-size photos held at once, in bytes. The last one opened stays, however large. */
const MOST_FULL_BYTES = 100_000_000;

/** After reading what is new has failed, or clearing up. */
const AGAIN_MS = 15_000;

/** Longest with nothing arriving, in ms. A slow photo is fine. A stuck one is not. */
const STALLED = 30_000;
const loadBlob = async (url: string, signal?: AbortSignal) => {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(), STALLED);
  };
  try {
    wait();
    // AbortSignal.any is not on iPhones before iOS 17.4.
    signal?.addEventListener("abort", () => stop.abort());
    if (signal?.aborted) stop.abort();
    const response = await fetch(url, { signal: stop.signal });
    if (!response.ok || !response.body) throw new Error(String(response.status));
    const parts: BlobPart[] = [];
    for (const reader = response.body.getReader(); ; wait()) {
      const { done, value } = await reader.read();
      if (done) return new Blob(parts, { type: response.headers.get("content-type") ?? "" });
      parts.push(value);
    }
  } finally {
    clearTimeout(timer);
  }
};

export type AlbumStore = ReturnType<typeof createAlbum>;

export function createAlbum({
  userId, client, storage = window.localStorage, load = loadBlob, hold: holdName = hold, whenFree: whenNameFree = whenFree,
  againMs, mostHeld = MOST_HELD, onStale = () => {}, onSettled = () => {}, bareEntries,
}: Options) {
  let known: Known<Photo> = NOTHING_KNOWN;
  let next: string | undefined;
  /** What was known when the server lost the place. It is shown until everything has been read again. */
  let old: Known<Photo> | null = null;
  let stopped = false;
  let reading: Promise<void> | null = null;
  let readAgain: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const held = new Map<string, Promise<string>>();
  /** Which small copies are on the screen, and in how many places. */
  const shown = new Map<string, number>();
  /** Full-size photos opened on this page. They are not sent twice, since sending them is what costs. */
  const opened = new Map<string, { url: Promise<string>; bytes: number; isHere: boolean; stop: AbortController }>();
  // Each page keeps its own list, because another one may be sending photos right now.
  const lists = `kairoscope.photos-sending.${userId}.`;
  const pending = createPending(storage, lists + crypto.randomUUID());
  const closed = new AbortController();
  let album = NO_ALBUM;

  function set(change: Partial<Album>) {
    if (stopped) return;
    const { sending } = change;
    if (sending) {
      // Every bit that is sent comes through here, and the same entries stay the same map.
      const bare = new Map(sending.flatMap(({ entryId, bare }) => (bare ? [[entryId, bare]] : [])));
      if (bare.size !== album.bare.size || [...bare].some(([id, timing]) => album.bare.get(id) !== timing)) change = { ...change, bare };
      const awaited = new Set(sending.map(({ entryId }) => entryId));
      if (awaited.size !== album.awaited.size || [...awaited].some((id) => !album.awaited.has(id))) change = { ...change, awaited };
      const { going, keys } = goingOn(book);
      const those = new Set(keys);
      change = { ...change, going, no: book.no, about: sending.filter(({ key }) => those.has(key)) };
    }
    album = { ...album, ...change };
    for (const listener of listeners) listener();
  }

  function takeIn(photos: readonly Photo[], deleted: readonly { id: string }[] = [], isAll = false) {
    const learned = learn(known, photos, deleted);
    // Everything there is can be less than what is shown.
    if (learned === known && !isAll) return;
    known = learned;
    const byEntry = groupByEntry(known.items.values());
    for (const some of byEntry.values()) some.sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1));
    for (const { id } of deleted) {
      letGo(id);
      letGoFull(id);
    }
    // One can be read here before its own answer comes.
    const arrived = new Map(album.arrived);
    for (const one of album.sending) {
      const id = ids.get(one.key);
      if (id && known.items.has(id)) arrived.set(id, one.key);
    }
    set({ photos: byEntry, arrived: arrived.size > album.arrived.size ? arrived : album.arrived });
  }

  function change(key: string, to: Partial<Sending>) {
    set({ sending: album.sending.map((one) => (one.key === key ? { ...one, ...to } : one)) });
  }
  const progress = new Map<string, number>();
  let telling: ReturnType<typeof setTimeout> | undefined;
  function progressed(key: string, sent: number) {
    // The server has answered, so it knows of this photo.
    if (!find(key)?.known) change(key, { known: true });
    progress.set(key, sent);
    telling ??= setTimeout(() => {
      telling = undefined;
      set({ progress: new Map(progress) });
    }, PROGRESS_MS);
  }
  /** Handed over, and not among those on their way yet. */
  const coming = new Set<{ count: number; marks: string[] }>();
  /**
   * These were picked again, and are on the line or on their way there, where the queue answers for them. So nothing says
   * any more that they were not added. Each is told by its mark, and never by counting: those still missing stay told.
   * What was lost for an entry that says something is settled only on that entry.
   */
  function settle(marks: readonly string[], entryId = NO_ENTRY) {
    if (stopped || marks.length === 0) return;
    const those = new Set(marks);
    const without = (one: Lost): Lost[] => {
      const isAlone = one.entryId === NO_ENTRY || one.bare === true || bareEntries?.stateOf(one.entryId) === "bare";
      const left = one.marks?.filter((mark) => !those.has(mark));
      if (!one.marks || !left || left.length === one.marks.length || (!isAlone && one.entryId !== entryId)) return [one];
      const count = one.count - (one.marks.length - left.length);
      return count > 0 ? [{ ...one, count, marks: left }] : [];
    };
    untold = untold.flatMap(without);
    set({ lost: album.lost.flatMap(without) });
    remember();
    onSettled(those);
  }
  /** So that the next visit can say what a closed page cut off, and look after what it left. */
  function remember() {
    // Only an entry that was begun can be left empty. The rest are a number, and the server never hears of them.
    const isBegun = ({ bare, entryId }: Sending) => !bare || begun.has(entryId);
    const now = groupByEntry(album.sending.filter(isBegun));
    const others = album.sending.filter((one) => !isBegun(one));
    const theirMarks = (some: readonly Sending[]) => some.flatMap(({ mark }) => mark ?? []);
    pending.write([
      ...album.lost, ...untold, ...Array.from([...emptied, ...[...halfSent].filter((id) => !album.photos.has(id))], (entryId): Lost => ({ entryId, count: 0 })),
      ...[...now].map(([entryId, some]): Lost => ({ entryId, count: some.length, marks: theirMarks(some), ...(some[0].bare && { bare: true }) })),
      ...[...coming, { count: others.length + album.cannot.length, marks: theirMarks(others) }].filter(({ count }) => count > 0)
        .map((some): Lost => ({ entryId: NO_ENTRY, ...some, bare: true })),
    ]);
  }

  // --- entries that may have nothing in them any more ---

  /** Those to look at. The server deletes one only if it is empty. */
  const emptied = new Set<string>();
  /** Those whose only photo may never come. A later visit looks at them again. */
  const halfSent = new Set<string>();
  /** Those being written on right now, and in how many places. */
  const written = new Map<string, number>();
  /** Never while a photo of it is still to come, or while something typed for it is not saved. */
  const mustWait = (entryId: string) =>
    album.awaited.has(entryId) || written.has(entryId) || [...leftOut.values()].some((one) => one.entryId === entryId) || bareEntries?.hasDraft(entryId) === true;
  let tidying = false;
  let tidyAgain = false;
  async function tidy() {
    if (stopped || !bareEntries) return;
    if (tidying) return void (tidyAgain = true);
    tidying = true;
    for (const entryId of [...emptied]) {
      if (mustWait(entryId)) continue;
      const theirs = album.lost.filter((one) => one.entryId === entryId);
      const became = await bareEntries.drop(entryId);
      if (stopped) return;
      if (became === "unreachable") {
        clearUpLater();
        break;
      }
      emptied.delete(entryId);
      if (became === "photo") halfSent.add(entryId);
      if (became === "gone") {
        // What never came is still told, without a place to go to.
        const nowhere = (some: readonly Lost[]) => some.map((one) => (one.entryId === entryId ? { ...one, entryId: NO_ENTRY } : one));
        untold = nowhere(untold);
        set({ lost: merge([...album.lost.filter((one) => one.entryId !== entryId), ...nowhere(theirs)]) });
      }
      remember();
    }
    tidying = false;
    tell();
    if (tidyAgain) {
      tidyAgain = false;
      void tidy();
    }
  }

  /** What entries and what photos there are, read since the last page closed. Until then nobody can say what it left behind. */
  let entriesRead = false;
  let photosRead = false;
  let closings = 0;
  /** Photos by themselves that closed pages cut off, until it is known whether they came after all. */
  let untold: Lost[] = [];
  async function settleLost() {
    if (stopped || !entriesRead || !photosRead) return;
    // Of a photo by itself that is there after all, only the answer was lost.
    untold = untold.flatMap((one) => {
      const count = one.bare ? one.count - (album.photos.get(one.entryId)?.length ?? 0) : one.count;
      return count > 0 ? [{ entryId: one.entryId, count, marks: one.marks }] : [];
    });
    await tidy();
  }
  /** Tells how many never came, once it is known whether their entry stays. */
  function tell() {
    if (stopped || !entriesRead || !photosRead) return;
    if (halfSent.size > 0) remember();
    const ready = untold.filter(({ entryId }) => !emptied.has(entryId) || mustWait(entryId));
    if (ready.length === 0) return;
    untold = untold.filter((one) => !ready.includes(one));
    set({ lost: merge([...album.lost, ...ready]) });
    remember();
  }

  // What earlier pages left behind, once each is known to be closed.
  holdName(pending.key, closed.signal);
  for (const key of listsIn(storage, lists)) {
    if (key === pending.key) continue;
    whenNameFree(key, closed.signal, () => {
      const left = createPending(storage, key);
      const lost = left.read();
      left.write([]);
      if (lost.length === 0) return;
      // Whatever they were, a photo that never came may have been all there was.
      for (const one of lost) if (one.entryId !== NO_ENTRY) emptied.add(one.entryId);
      untold = [...untold, ...lost.filter(({ bare }) => bare)];
      set({ lost: merge([...album.lost, ...lost.filter(({ bare, count }) => !bare && count > 0)]) });
      remember();
      // Its last photo may have landed after what was read here, and then its entry has to stay.
      closings++;
      const wasRead = entriesRead || photosRead;
      entriesRead = photosRead = false;
      if (wasRead) onStale();
    });
  }

  // --- on their way ---

  /** Whose turn it is, and what waits and why. Nothing else here knows, and it is changed only by `turn`. */
  let book: Book = emptyBook(againMs);
  let due: ReturnType<typeof setTimeout> | undefined;
  /** The tries that are under way. One that was stopped or dropped is not here any more, whatever still comes of it. */
  const tries = new Map<string, AbortController>();
  /** The IDs under which the server may have heard of them. */
  const ids = new Map<string, string>();
  const find = (key: string) => album.sending.find((one) => one.key === key);

  /** From one book to the next: shows it, and sends what may be sent now. `problem` is why one failed. */
  function turn(to: (book: Book, at: number) => Book, { added = [], problem }: { added?: readonly Sending[]; problem?: string } = {}) {
    if (stopped) return;
    // One time for all of it, so that what is not due yet when it is looked at gets its timer below.
    const now = Date.now();
    book = to(book, now);
    const sends: string[] = [];
    for (let key = nextUp(book, now); key !== null; key = nextUp(book, now)) {
      book = begunIn(book, key, now);
      sends.push(key);
    }
    for (const [key, one] of tries) {
      if (book.turns.get(key) === "going") continue;
      one.abort();
      tries.delete(key);
    }
    const sending = [...album.sending, ...added].flatMap((one) => {
      const turn = book.turns.get(one.key);
      if (!turn) return [];
      return turn === one.turn ? [one] : [{ ...one, turn, problem: turn === "failed" ? problem ?? COPY.notAdded : turn === "queued" || turn === "going" ? null : COPY.waits }];
    });
    const isSame = sending.length === album.sending.length && sending.every((one, i) => one === album.sending[i]);
    if (!isSame) {
      set({ sending });
      for (const some of [ids, progress]) for (const key of some.keys()) if (!book.turns.has(key)) some.delete(key);
      remember();
    }
    clearTimeout(due);
    // One that is due already waits for a place, and whatever makes room comes through here.
    if (book.lookAt !== null && book.lookAt > now) due = setTimeout(() => turn((book) => book), book.lookAt - now);
    for (const key of sends) void send(key);
  }

  async function send(key: string) {
    const mine = new AbortController();
    tries.set(key, mine);
    const answer = await attempt(key, mine.signal).catch((): Awaited<ReturnType<typeof attempt>> => ({ ok: false, error: "", message: COPY.notAdded }));
    if (stopped) return;
    if (answer.ok && answer.photo) {
      // It is on the line, whatever was decided about it meanwhile.
      const { photo } = answer;
      if (find(key)) set({ arrived: new Map(album.arrived).set(photo.id, key) });
      takeIn([photo]);
    }
    if (answer.ok && answer.photo) return turn((book, at) => arrived(book, key, at));
    if (tries.get(key) !== mine) return;
    // One that was there already says nothing about the connection, and an entry may have been made for it.
    if (answer.ok) return drop([key]);
    tries.delete(key);
    const miss = PASSING[answer.error];
    if (miss) return turn((book, at) => missed(book, key, miss, at));
    if (find(key)?.bare && UNREADABLE.includes(answer.error)) {
      // It leaves the line, and the corner says so.
      set({ cannot: [...album.cannot, answer.error] });
      return drop([key]);
    }
    turn((book, at) => failed(book, key, at), { problem: answer.message });
  }

  const ENDED = { ok: false, error: "", message: "" } as const;
  /** Everything it takes for one photo to be on the line. Without a photo in the answer it was there already. */
  async function attempt(key: string, signal: AbortSignal): Promise<Answer<{ photo?: Photo }>> {
    let isSecond = false;
    for (;;) {
      const one = find(key);
      if (!one || signal.aborted) return ENDED;
      if (one.bare && spent.has(one.entryId)) {
        await moveOn(one);
        continue;
      }
      const looked = await client.look(one.file);
      if (!looked.ok && isSecond) return looked;
      if (!looked.ok) {
        // A phone short of memory can fail to open a photo once.
        isSecond = true;
        continue;
      }
      if (await isAmong(one.file, one.bare ? known.items.values() : album.photos.get(one.entryId) ?? [])) return { ok: true };
      if (signal.aborted) return ENDED;
      if (one.bare) {
        const entry = await makeEntry(one.entryId, one.bare);
        if (signal.aborted) return ENDED;
        if (!entry.ok && entry.error === "deleted") {
          await moveOn(one);
          continue;
        }
        if (!entry.ok) return entry;
      }
      const id = await freeId(one);
      if (signal.aborted) return ENDED;
      if (!id) return { ok: false, error: "photo_unreadable", message: "That photo could not be read." };
      if (known.items.has(id)) return { ok: true };
      const twin = album.sending.find((other) => other.key !== key && other.entryId === one.entryId && ids.get(other.key) === id);
      // Picked twice for the same entry. The one that moves is enough.
      if (twin && isMoving(twin)) return { ok: true };
      if (twin) turn((book, at) => left(book, [twin.key], at));
      ids.set(key, id);
      const onProgress: OnProgress = (sent) => progressed(key, sent);
      const answer = await client.add({ id, entryId: one.entryId, place: one.place, file: one.file }, onProgress, signal);
      // Its small copy was made here, so it need not be loaded.
      if (answer.ok && !stopped) holdSmall(answer.photo.id, Promise.resolve(URL.createObjectURL(looked.small)));
      if (answer.ok || answer.error !== "deleted" || signal.aborted) return answer;
      if (answer.id === id) {
        // It was deleted once, which had not been read here. Now they want it back.
        known = learn(known, [], [{ id }]);
        continue;
      }
      // Its entry was, and then what is known here is out of date.
      onStale();
      if (!one.bare) return answer;
      await moveOn(one);
    }
  }

  /** Whether a file is one of these photos. It is read only when one of the same size is there, and then all of it counts. */
  async function isAmong(file: Blob, photos: Iterable<Photo>): Promise<boolean> {
    for (const photo of photos) {
      if (photo.bytes !== file.size) continue;
      if (isWorkedOut(photo.id)) {
        // The IDs before the one it has are deleted ones.
        for (let nth = 0; ; nth++) {
          const id = await client.idFor(file, photo.entryId, nth);
          if (id === photo.id) return true;
          if (!id || !known.gone.has(id)) break;
        }
      } else {
        const looked = await client.look(file);
        if (looked.ok && looksLike(photo, looked.facts)) return true;
      }
    }
    return false;
  }

  /** The first ID this photo can have on its entry, or null when its file cannot be read. */
  async function freeId({ file, entryId }: Sending): Promise<string | null> {
    for (let nth = 0; ; nth++) {
      const id = await client.idFor(file, entryId, nth);
      if (!id) return null;
      // Given up on, and now wanted again. If the server is hearing of that right now, its answer says which ID is free.
      await leftOut.get(id)?.telling;
      leftOut.delete(id);
      if (!known.gone.has(id)) return id;
    }
  }

  /** Entries of photos by themselves that the server has, and those it may have. */
  const made = new Set<string>();
  const begun = new Set<string>();
  /** These are deleted, so a photo on its way to one goes to another. */
  const spent = new Set<string>();
  async function makeEntry(entryId: string, timing: EntryTiming): Promise<Answer<object>> {
    if (!bareEntries || made.has(entryId)) return { ok: true };
    // Before it is sent, so that a page that closes now leaves word of it.
    begun.add(entryId);
    remember();
    let answer = await bareEntries.make(entryId, timing);
    if (answer.ok && isBare(answer.entry) && !sameTiming(answer.entry.timing, timing)) {
      // A try that never finished made it, with another date. If its photo did arrive, the date it has there stays.
      const news = await client.changes(next);
      if (!news.ok) return news;
      takeIn(news.photos, news.deleted);
      if (!album.photos.has(entryId)) answer = await bareEntries.make(entryId, timing, answer.entry.version);
    }
    if (answer.ok) made.add(entryId);
    return answer;
  }
  /** Its entry is deleted, so it gets another one. */
  async function moveOn({ key, entryId, file }: Sending) {
    spent.add(entryId);
    begun.delete(entryId);
    made.delete(entryId);
    ids.delete(key);
    change(key, { entryId: await aloneId(file, album.awaited) });
  }
  /** An entry's ID for a photo by itself: the same for the same photo, unless that one is deleted or in use. */
  async function aloneId(file: Blob, inUse: ReadonlySet<string>): Promise<string> {
    const said = await client.glance(file);
    for (let nth = 0; said.ok; nth++) {
      const id = await client.aloneIdFor(said, nth);
      const state = inUse.has(id) || spent.has(id) ? "gone" : bareEntries?.stateOf(id) ?? "free";
      // One that says nothing and has no photo is what a closed page left. The photo goes on from there.
      if (state === "free" || (state === "bare" && !album.photos.has(id))) return id;
    }
    return crypto.randomUUID();
  }

  async function begin(added: readonly Sending[]) {
    if (added.length === 0) return;
    turn((book, at) => queued(book, added.map(({ key }) => key), at), { added });
    // Together, so that they come onto the line as one.
    const facts = new Map(await Promise.all(added.map(async ({ key, file, mark }): Promise<[string, Pick<Sending, "facts" | "mark">]> => {
      const said = await client.glance(file);
      if (!said.ok) return [key, {}];
      mark ??= (await client.markOf(file)) ?? undefined;
      const opened = !said.size && added.length <= FEW ? await client.look(file) : null;
      // A square is cut from the middle of whatever comes, until it is known.
      const { width, height } = said.size ?? (opened?.ok ? opened.facts : { width: 1, height: 1 });
      return [key, { mark, facts: { taken: said.taken, width, height } }];
    })));
    set({ sending: album.sending.map((one) => ({ ...one, ...facts.get(one.key) })) });
    settle([...facts.values()].flatMap(({ mark }) => mark ?? []), added[0].entryId);
  }

  // --- what the person gave up on ---

  /** By ID, until the server has heard it. It may have such a photo already, with only its answer lost, and then it stays. */
  const leftOut = new Map<string, { entryId: string; telling?: Promise<void> }>();
  function drop(keys: readonly string[]) {
    for (const key of keys) {
      const one = find(key);
      const id = ids.get(key);
      if (one && id && !known.items.has(id)) leftOut.set(id, { entryId: one.entryId });
      // What was never asked for is not there, and deleting it would only leave a mark.
      if (one && !album.photos.has(one.entryId) && (!one.bare || begun.has(one.entryId))) emptied.add(one.entryId);
    }
    turn((book, at) => left(book, keys, at));
    remember();
    clearUp();
  }
  let clearing: ReturnType<typeof setTimeout> | undefined;
  function clearUp() {
    if (stopped) return;
    clearTimeout(clearing);
    clearing = undefined;
    for (const [id, one] of leftOut) {
      one.telling ??= client.giveUp(id).then((answer) => {
        one.telling = undefined;
        if (stopped) return;
        if (!answer.ok) return clearUpLater();
        if (leftOut.get(id) === one) leftOut.delete(id);
        takeIn(answer.photo ? [answer.photo] : [], answer.deleted ? [answer.deleted] : []);
        void tidy();
      });
    }
    void tidy();
  }
  function clearUpLater() {
    if (!stopped) clearing ??= setTimeout(clearUp, againMs ?? AGAIN_MS);
  }

  function letGo(id: string) {
    void held.get(id)?.then(URL.revokeObjectURL, () => {});
    held.delete(id);
  }

  function holdSmall(id: string, url: Promise<string>) {
    held.set(id, url);
    for (const old of held.keys()) {
      if (held.size <= mostHeld) return;
      if (old !== id && !shown.has(old)) letGo(old);
    }
  }
  function letGoFull(id: string) {
    const one = opened.get(id);
    one?.stop.abort();
    void one?.url.then(URL.revokeObjectURL, () => {});
    opened.delete(id);
  }

  const marksOf = async (files: readonly Blob[]) => (await Promise.all(files.map(client.markOf))).filter((mark) => mark !== null);

  /** Whether a file is one of these others, byte for byte. */
  async function isOneOf(file: Blob, others: readonly Blob[]): Promise<boolean> {
    for (const other of others) {
      if (file.size !== other.size) continue;
      const [its, theirs] = [await client.glance(file), await client.glance(other)];
      if (its.ok && theirs.ok && its.print === theirs.print && await client.sameFile(file, other)) return true;
    }
    return false;
  }

  /** Links are asked for together, however many photos ask at once. */
  let wanted: { id: string; got(url: string): void; lost(error: unknown): void }[] = [];
  function linkTo(id: string): Promise<string> {
    return new Promise((got, lost) => {
      wanted.push({ id, got, lost });
      if (wanted.length > 1) return;
      setTimeout(async () => {
        const asked = wanted;
        wanted = [];
        const answer = await client.links("small", [...new Set(asked.map((one) => one.id))]);
        for (const one of asked) {
          const url = answer.ok ? answer.links[one.id]?.url : undefined;
          if (url) one.got(url);
          else one.lost(new Error("No link"));
        }
      });
    });
  }

  function read(): Promise<void> {
    if (stopped) return Promise.resolve();
    clearTimeout(readAgain);
    const before = closings;
    reading ??= (async () => {
      const answer = await client.changes(next);
      if (stopped) return;
      if (answer.ok) {
        next = answer.next;
        // What came or went since then still counts.
        if (old) known = without(known, old);
        const isAll = old !== null;
        old = null;
        takeIn(answer.photos, answer.deleted, isAll);
        if (!album.isRead) set({ isRead: true });
        photosRead = before === closings;
        void settleLost();
      } else {
        if (answer.error === "bad_since") {
          // From the beginning, and what does not come back is gone.
          next = undefined;
          old = known;
        }
        // Being signed out is for person.ts to notice, and it stops this.
        readAgain = setTimeout(() => void read(), againMs ?? AGAIN_MS);
      }
    })().finally(() => {
      reading = null;
      // A page closed while this was read.
      if (album.isRead && before !== closings) void read();
    });
    return reading;
  }

  return {
    get: () => album,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** Reads what is new, and tries again what the network stopped. */
    refresh(): Promise<void> {
      turn(cameBack);
      clearUp();
      return read();
    },

    /** The person's entries have come, or came again. */
    entriesRead() {
      entriesRead = true;
      void settleLost();
    },

    /** Which of these are on the line already, or on their way there, or picked twice. */
    async alreadyThere(files: readonly Blob[]): Promise<ReadonlySet<Blob>> {
      const there = new Set<Blob>();
      const bySize = groupBy(known.items.values(), ({ bytes }) => bytes);
      const others = groupBy(album.sending.filter(isMoving).map(({ file }) => file), ({ size }) => size);
      for (const file of files) {
        const twins = others.get(file.size) ?? [];
        const isOnLine = await isAmong(file, bySize.get(file.size) ?? []);
        if (isOnLine) settle(await marksOf([file]));
        if (isOnLine || await isOneOf(file, twins)) there.add(file);
        else others.set(file.size, [...twins, file]);
      }
      return there;
    },

    /**
     * Puts photos on the line by themselves, each when it was. Gives back the entries they will be.
     * How many there are is written down before it waits for anything, since the page can close at any moment.
     */
    async addBare(photos: readonly { file: Blob; timing: EntryTiming }[]): Promise<{ id: string; timing: EntryTiming }[]> {
      if (stopped) pending.write([...pending.read(), { entryId: NO_ENTRY, count: photos.length, bare: true }]);
      const batch = { count: photos.length, marks: [] as string[] };
      if (!stopped) {
        coming.add(batch);
        remember();
      }
      batch.marks = await marksOf(photos.map(({ file }) => file));
      settle(batch.marks);
      const inUse = new Set(album.sending.map(({ entryId }) => entryId));
      const added: Sending[] = [];
      const anew: string[] = [];
      const placed: { id: string; timing: EntryTiming }[] = [];
      for (const { file, timing } of photos) {
        let same: Sending | undefined;
        for (const one of album.sending) if (!same && one.bare && !isMoving(one) && await isOneOf(file, [one.file])) same = one;
        if (same) {
          // It stopped, and picking it again says that they want it, with this file and this date.
          made.delete(same.entryId);
          change(same.key, { file, bare: timing });
          anew.push(same.key);
          placed.push({ id: same.entryId, timing });
          continue;
        }
        const entryId = await aloneId(file, inUse);
        inUse.add(entryId);
        added.push({ key: crypto.randomUUID(), entryId, file, place: 1, turn: "queued", problem: null, bare: timing, mark: (await client.markOf(file)) ?? undefined });
        placed.push({ id: entryId, timing });
      }
      if (stopped) return placed;
      if (anew.length > 0) turn((book, at) => queued(book, anew, at));
      coming.delete(batch);
      void begin(added);
      remember();
      return placed;
    },

    /** These cannot go up, and nobody has said so yet. */
    tell(errors: readonly string[]) {
      if (errors.length === 0) return;
      set({ cannot: [...album.cannot, ...errors] });
      remember();
    },
    /** The person has read it. */
    forgetCannot() {
      set({ cannot: [] });
      remember();
    },

    /** Sends nothing more of these until `goOn`. What has arrived stays. */
    stopSending: () => turn(stoppedIn),
    goOn: () => turn(goneOn),
    /** Drops what stopped and what was refused. */
    leaveOut: () => drop(album.sending.filter(({ turn }) => turn === "stopped" || turn === "refused").map(({ key }) => key)),

    /** Adds photos to an entry the server has, after the ones that are there. Gives back their keys. */
    add(entryId: string, files: readonly Blob[]): string[] {
      if (stopped) {
        pending.write([...pending.read(), { entryId, count: files.length }]);
        return [];
      }
      const there = [...(album.photos.get(entryId) ?? []), ...album.sending.filter((one) => one.entryId === entryId)];
      const first = placeAfter(there.map(({ place }) => place));
      const added = files.map((file, i): Sending =>
        ({ key: crypto.randomUUID(), entryId, file, place: first + i, turn: "queued", problem: null }));
      void begin(added);
      return added.map(({ key }) => key);
    },
    /** Tries one again that failed, or else everything that waits. */
    retry: (key: string) => turn((book, at) => (book.turns.get(key) === "failed" ? queued(book, [key], at) : goneOn(book, at))),
    /** Drops a photo that has not arrived, at once. */
    drop: (key: string) => drop([key]),
    /** What the server said of a photo, such as where it stands now. */
    takeIn: (photo: Photo) => takeIn([photo]),
    /** Erases a photo for good. An entry that was nothing else goes after it. */
    async remove(id: string) {
      const entryId = known.items.get(id)?.entryId;
      // Before anything can go wrong, such as the page closing in between.
      if (entryId && album.photos.get(entryId)?.length === 1) emptied.add(entryId);
      remember();
      const answer = await client.remove(id);
      if (answer.ok) takeIn([], [answer.deleted]);
      // Another one may have been deleted meanwhile, and then this was the last.
      if (entryId && !album.photos.has(entryId)) emptied.add(entryId);
      void tidy();
      return answer;
    },
    /** While somebody writes on an entry it is not cleaned up. Call what this returns when they are done. */
    write(entryId: string): () => void {
      written.set(entryId, (written.get(entryId) ?? 0) + 1);
      return () => {
        const left = written.get(entryId)! - 1;
        if (left > 0) written.set(entryId, left);
        else written.delete(entryId);
        // What was typed last is filed first.
        setTimeout(() => void tidy());
      };
    },
    /** Waits until the server knows of a photo of this entry. False when none gets that far now. The person waits too, so one goes ahead of the queue. */
    hasOne: (entryId: string) => new Promise<boolean>((done) => {
      const theirs = () => album.sending.filter((one) => one.entryId === entryId && one.turn !== "failed");
      const isThere = () => album.photos.has(entryId) || theirs().some(({ known }) => known);
      const isGoing = () => theirs().some(({ turn }) => turn === "going");
      const [first] = theirs();
      if (!isThere() && !isGoing() && first) {
        turn((book, at) => begunIn(book, first.key, at));
        void send(first.key);
      }
      const look = () => {
        if (!isThere() && !stopped && isGoing()) return;
        listeners.delete(look);
        done(isThere() && !stopped);
      };
      listeners.add(look);
      look();
    }),
    /**
     * The entry is erased, and its photos with it. Unless the person did that here, a photo by itself that was
     * still on its way there goes on to another entry, and they are told of the others.
     */
    entryGone(entryId: string, wasErasedHere = false) {
      const all = album.sending.filter((one) => one.entryId === entryId);
      const theirs = wasErasedHere ? all : all.filter(({ bare }) => !bare);
      emptied.delete(entryId);
      halfSent.delete(entryId);
      spent.add(entryId);
      made.delete(entryId);
      begun.delete(entryId);
      if (theirs.length + (album.photos.get(entryId)?.length ?? 0) === 0 && !album.lost.some((one) => one.entryId === entryId)) return;
      const others = <T extends { entryId: string }>(all: readonly T[]) => all.filter((one) => one.entryId !== entryId);
      const untoldOf = wasErasedHere || theirs.length === 0 ? [] : [{ entryId: NO_ENTRY, count: theirs.length, marks: theirs.flatMap(({ mark }) => mark ?? []) }];
      set({ lost: merge([...others(album.lost), ...untoldOf]) });
      turn((book, at) => left(book, theirs.map(({ key }) => key), at));
      remember();
      takeIn([], (album.photos.get(entryId) ?? []).map(({ id }) => ({ id })));
    },

    /** While a small copy is on the screen it is never let go. Call what this returns when it no longer is. */
    show(id: string): () => void {
      shown.set(id, (shown.get(id) ?? 0) + 1);
      return () => {
        const left = shown.get(id)! - 1;
        if (left > 0) shown.set(id, left);
        else shown.delete(id);
      };
    },
    /** An address on this page for a photo's small copy. It is loaded once, however often it is shown. */
    small(id: string): Promise<string> {
      const have = held.get(id);
      if (have) {
        // The last used stay longest.
        held.delete(id);
        held.set(id, have);
        return have;
      }
      const loading = linkTo(id).then((url) => load(url)).then((blob) => {
        if (stopped) throw new Error("Signed out");
        return URL.createObjectURL(blob);
      });
      holdSmall(id, loading);
      loading.catch(() => held.get(id) === loading && held.delete(id));
      return loading;
    },
    /**
     * An address on this page for the full-size file, or null when it cannot be loaded, or is not here to
     * ask for: a linked photo is in the person's own library. Only for a
     * photo someone opened: sending it is what costs, so opening it again does not send it again. `left` says
     * that they have gone on to something else, and what has not arrived by then is not waited for.
     */
    async full(id: string, left?: AbortSignal): Promise<string | null> {
      if (isLinked(known.items.get(id) ?? {})) return null;
      let one = opened.get(id);
      if (!one) {
        const stop = new AbortController();
        const url = (async () => {
          const answer = await client.links("full", [id]);
          const link = answer.ok ? answer.links[id]?.url : undefined;
          if (!link) throw new Error("No link");
          const blob = await load(link, stop.signal);
          if (stop.signal.aborted) throw new Error("Not wanted any more");
          return URL.createObjectURL(blob);
        })();
        one = { url, bytes: known.items.get(id)?.bytes ?? 0, isHere: false, stop };
        const made = one;
        url.then(() => (made.isHere = true), () => {});
        url.catch(() => opened.get(id)?.url === url && opened.delete(id));
      }
      const wanted = one;
      left?.addEventListener("abort", () => !wanted.isHere && opened.get(id) === wanted && letGoFull(id));
      // The last opened stays longest.
      opened.delete(id);
      opened.set(id, one);
      let bytes = [...opened.values()].reduce((sum, { bytes }) => sum + bytes, 0);
      for (const [old, { bytes: its }] of [...opened]) {
        if (bytes <= MOST_FULL_BYTES || old === id) break;
        bytes -= its;
        letGoFull(old);
      }
      return one.url.catch(() => null);
    },

    /** The person has read what was cut off from these entries. */
    forgetLost(entryIds: readonly string[]) {
      set({ lost: album.lost.filter((one) => !entryIds.includes(one.entryId)) });
      remember();
    },

    /** Nothing of this person's is held from here on. */
    stop() {
      stopped = true;
      clearTimeout(readAgain);
      clearTimeout(due);
      clearTimeout(clearing);
      clearTimeout(telling);
      closed.abort();
      for (const listener of listeners) listener();
      listeners.clear();
      // What did not arrive is told on their next visit, as after a page that closed.
      for (const one of tries.values()) one.abort();
      for (const id of [...held.keys()]) letGo(id);
      for (const id of [...opened.keys()]) letGoFull(id);
    },
  };
}

function groupBy<K, T>(all: Iterable<T>, keyOf: (one: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const one of all) {
    const group = groups.get(keyOf(one));
    if (group) group.push(one);
    else groups.set(keyOf(one), [one]);
  }
  return groups;
}
const isMoving = ({ turn }: Sending) => turn === "queued" || turn === "going" || turn === "missed";
const groupByEntry = <T extends { entryId: string }>(all: Iterable<T>) => groupBy(all, ({ entryId }) => entryId);

/** Calls back once the page that held this name is gone, which is at once if none does. */
export type WhenFree = (name: string, signal: AbortSignal, then: () => void) => void;
const whenFree: WhenFree = (name, signal, then) => {
  if (!("locks" in navigator)) return then();
  navigator.locks.request(name, { signal }, then).catch(() => {});
};
/** Holds a name for as long as this page is open. */
export type Hold = (name: string, signal: AbortSignal) => void;
const hold: Hold = (name, signal) => {
  if (!("locks" in navigator)) return;
  navigator.locks.request(name, () => new Promise<void>((free) => signal.addEventListener("abort", () => free()))).catch(() => {});
};

function createPending(storage: PhoneStorage, key: string) {
  return {
    key,
    read(): Lost[] {
      try {
        const lost: unknown = JSON.parse(storage.getItem(key) ?? "[]");
        return Array.isArray(lost) ? lost : [];
      } catch {
        return [];
      }
    },
    write(lost: Lost[]) {
      try {
        if (lost.length === 0) storage.removeItem(key);
        else storage.setItem(key, JSON.stringify(merge(lost)));
      } catch {
        // Then the next visit cannot say.
      }
    },
  };
}

/** One line for each entry, in which the same photo counts once. */
function merge(lost: readonly Lost[]): Lost[] {
  const merged = new Map<string, Lost>();
  for (const one of lost) {
    const before = merged.get(one.entryId);
    const marks = new Set([...(before?.marks ?? []), ...(one.marks ?? [])]);
    const twice = (before?.marks?.length ?? 0) + (one.marks?.length ?? 0) - marks.size;
    merged.set(one.entryId, { ...before, ...one, count: (before?.count ?? 0) + one.count - twice, ...(marks.size > 0 && { marks: [...marks] }) });
  }
  return [...merged.values()];
}

function listsIn(storage: PhoneStorage, prefix: string): string[] {
  try {
    return Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "").filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}
