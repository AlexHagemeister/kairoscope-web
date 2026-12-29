// A person's photos on this page: which entry has which, the ones still on their way, and the small
// copies that have been loaded. person.ts makes one for whoever is signed in, and stops it when they
// leave. Nothing of a photo stays on the phone after that.

import { learn, NOTHING_KNOWN, sameTiming, without, type Known } from "@/core/entry";
import { placeAfter, type Photo } from "@/core/photo";
import type { Answer } from "../api-client";
import { isWorkedOut } from "@/core/photo/identity";
import { afterMiss, againIn, givesUp, holdsBack, STEADY } from "@/core/photo/sending";
import type { EntryTiming, GivenDate } from "@/core/time";
import { NOT_STORED, type OnProgress, type PhotosClient, type Unsent } from "../photos-client";

/** A photo on its way to an entry. */
export interface Sending {
  key: string;
  entryId: string;
  file: Blob;
  place: number;
  /** Why it stopped, or null while it is moving or waits for its turn. */
  problem: string | null;
  /** It stopped because of the network, and is tried again without being asked. */
  retries?: boolean;
  /** What its file says, once its head has been read. Undefined when it says nothing. */
  facts?: { taken?: GivenDate; width: number; height: number };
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
}
/** In place of an entry's ID, for photos by themselves that never arrived and have left nothing behind. */
export const NO_ENTRY = "";

/**
 * - on: photos are going up, or there are none to.
 * - waiting: the network is gone, and it goes on by itself.
 * - stopped: the person stopped it.
 * - refused: the server or the storage said no, again and again. Nothing more is sent until the person says so.
 */
export type Going = "on" | "waiting" | "stopped" | "refused";

export interface Album {
  photos: ReadonlyMap<string, readonly Photo[]>;
  sending: readonly Sending[];
  going: Going;
  /** How much of each has been sent, from 0 to 1, by its key. Apart from the rest, since it changes all the time. */
  progress: ReadonlyMap<string, number>;
  /** Photos put aside because nobody has said when they were. They are held only as long as the page is open. */
  undated: readonly File[];
  /** How many photos that were by themselves could not be read when their turn came. */
  unread: number;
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

/** What becomes of entries that are nothing but photos. Without this, no photo can be added by itself. */
export interface BareEntries {
  /** Makes it, or finds it made. */
  make(entryId: string, timing: EntryTiming): Promise<Answer<object>>;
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

type Client = Pick<PhotosClient, "glance" | "sameFile" | "idFor" | "aloneIdFor" | "pause" | "look" | "add" | "retry" | "discard" | "unsent" | "remove" | "changes" | "links">;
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
  bareEntries?: BareEntries;
}

const COPY = { retries: "Waiting to be added." };

/**
 * More at once make each one slower, and a phone keeps the rest waiting anyway. Two, so that one
 * that is stuck does not hold up the others.
 */
const MOST_AT_ONCE = 2;
/** Worth another try without being asked: no answer came, or a no that may not last. */
const PASSING = ["unreachable", "unavailable", NOT_STORED];
/** The file's own fault, so there is nothing to try again. */
const UNREADABLE = ["photo_unreadable", "photo_type_unknown", "photo_too_large", "video"];
/** What was sent of each photo is told this often, and not for every piece. */
const PROGRESS_MS = 250;
/** Up to this many, the shape of a photo is worth opening it for when its file's head does not say. */
const FEW = 12;
/** A photo deleted this often and picked again is no longer looked for among those that are there. */
const MOST_TIMES = 5;
/**
 * Small copies held at once. About 100 KB each. Enough for a stack of hundreds to be looked through and
 * back without sending any of them twice.
 */
const MOST_HELD = 400;
/** Full-size photos held at once, in bytes. The last one opened stays, however large. */
const MOST_FULL_BYTES = 100_000_000;

/** After reading what is new has failed. */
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
  againMs = AGAIN_MS, mostHeld = MOST_HELD, onStale = () => {}, bareEntries,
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
  let album: Album = { photos: new Map(), sending: [], lost: [], isRead: false, arrived: new Map(), bare: new Map(), awaited: new Set(), going: "on", progress: new Map(), undated: [], unread: 0 };

  let pace = STEADY;
  /** How many photos have looked whether the network is back since the last one arrived. */
  let looks = 0;
  let halted: "stopped" | "refused" | null = null;
  const isStopped = () => halted === "stopped";
  const goingWith = (sending: readonly Sending[]): Going =>
    sending.length === 0 ? "on" : halted ?? (holdsBack(pace) || sending.every(({ retries }) => retries) ? "waiting" : "on");

  function set(change: Partial<Album>) {
    if (stopped) return;
    if (change.sending) {
      const bare = new Map(change.sending.flatMap(({ entryId, bare }) => (bare ? [[entryId, bare]] : [])));
      // Every bit that is sent comes through here, and the same entries stay the same map.
      if (bare.size !== album.bare.size || [...bare.keys()].some((id) => !album.bare.has(id))) change = { ...change, bare };
      const awaited = new Set((change.sending ?? []).map(({ entryId }) => entryId));
      if (awaited.size !== album.awaited.size || [...awaited].some((id) => !album.awaited.has(id))) change = { ...change, awaited };
    }
    const going = goingWith(change.sending ?? album.sending);
    if (going !== album.going) change = { ...change, going };
    album = { ...album, ...change };
    for (const listener of listeners) listener();
  }

  function takeIn(photos: readonly Photo[], deleted: readonly { id: string }[] = [], isAll = false) {
    const wanted = photos.filter(({ id }) => ![...leftOut].some((unsent) => unsent.id === id));
    const learned = learn(known, wanted, deleted);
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
      const id = unsentOf(one)?.id;
      if (id && known.items.has(id)) arrived.set(id, one.key);
    }
    set({ photos: byEntry, arrived: arrived.size > album.arrived.size ? arrived : album.arrived });
  }

  function change(key: string, to: Partial<Sending>) {
    set({ sending: album.sending.map((one) => (one.key === key ? { ...one, ...to } : one)) });
  }
  function finish(key: string) {
    progress.delete(key);
    set({ sending: album.sending.filter((one) => one.key !== key) });
    remember();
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
  /** So that the next visit can say what a closed page cut off, and look after what it left. */
  function remember() {
    // Only an entry that was begun can be left empty. The rest are a number, and the server never hears of them.
    const isBegun = ({ bare, entryId }: Sending) => !bare || begun.has(entryId);
    const now = groupByEntry(album.sending.filter(isBegun));
    const others = album.sending.filter((one) => !isBegun(one)).length + album.undated.length + album.unread;
    pending.write([
      ...album.lost, ...untold, ...Array.from([...emptied, ...[...halfSent].filter((id) => !album.photos.has(id))], (entryId): Lost => ({ entryId, count: 0 })),
      ...[...now].map(([entryId, some]): Lost => ({ entryId, count: some.length, ...(some[0].bare && { bare: true }) })),
      ...(others > 0 ? [{ entryId: NO_ENTRY, count: others, bare: true as const }] : []),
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
    album.awaited.has(entryId) || written.has(entryId) || [...leftOut].some((one) => one.entryId === entryId) || bareEntries?.hasDraft(entryId) === true;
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
        retryLater();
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
      return count > 0 ? [{ entryId: one.entryId, count }] : [];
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

  const unsentOf = ({ file, entryId }: Sending) => client.unsent().find((one) => one.file === file && one.entryId === entryId);

  /** Entries of photos by themselves that the server has, and those it may have. */
  const made = new Set<string>();
  const begun = new Set<string>();
  async function makeEntry({ file, entryId }: Sending, bare: EntryTiming): Promise<Answer<object>> {
    if (!bareEntries || made.has(entryId)) return { ok: true };
    // One that cannot be read gets no entry.
    const looked = await client.look(file);
    if (!looked.ok || stopped || isStopped() || !album.bare.has(entryId)) return looked;
    // Before it is sent, so that a page that closes now leaves word of it.
    begun.add(entryId);
    remember();
    const answer = await bareEntries.make(entryId, bare);
    if (answer.ok) made.add(entryId);
    return answer;
  }

  /** An entry's ID for a photo by itself: the same for the same photo, unless that one is deleted or in use. */
  async function aloneId(file: Blob, inUse: ReadonlySet<string>): Promise<string> {
    const said = await client.glance(file);
    for (let nth = 0; said.ok; nth++) {
      const id = await client.aloneIdFor(said, nth);
      const state = inUse.has(id) ? "gone" : bareEntries?.stateOf(id) ?? "free";
      // One that says nothing and has no photo is what a closed page left. The photo goes on from there.
      if (state === "free" || (state === "bare" && !album.photos.has(id))) return id;
    }
    return crypto.randomUUID();
  }
  /** The same for a photo on its entry. */
  async function photoId({ file, entryId }: Sending): Promise<string> {
    for (let nth = 0; ; nth++) {
      const id = await client.idFor(file, entryId, nth);
      if (!known.gone.has(id)) return id;
    }
  }

  /** Tried, and not arrived. */
  const missed = new Set<string>();
  /** Those that got one more chance: a phone short of memory can fail to open a photo, and an ID can turn out to be used up. */
  const tried = new Set<string>();
  const oneMore = (key: string) => !tried.has(key) && !!tried.add(key);
  async function run(one: Sending) {
    const isWanted = () => !stopped && album.sending.some(({ key }) => key === one.key);
    const entry: Answer<object> = one.bare ? await makeEntry(one, one.bare) : { ok: true };
    if (!isWanted()) return;
    if (isStopped()) return void queue.add(one.key);
    if (one.bare && !entry.ok && entry.error === "deleted" && oneMore(one.key)) {
      // Such an entry was there once, which had not been read here. It gets another ID.
      const entryId = await aloneId(one.file, new Set([one.entryId, ...album.awaited]));
      begun.delete(one.entryId);
      change(one.key, { entryId });
      return void queue.add(one.key);
    }
    let answer: Awaited<ReturnType<Client["add"]>> | Extract<Answer<object>, { ok: false }>;
    if (!entry.ok) answer = entry;
    else {
      const before = unsentOf(one);
      const id = before?.id ?? await photoId(one);
      if (!isWanted()) return;
      if (isStopped()) return void queue.add(one.key);
      // Picked again for the same entry, and there already.
      if (known.items.has(id)) return finish(one.key);
      const onProgress: OnProgress = (sent) => progressed(one.key, sent);
      answer = await (before ? client.retry(before, onProgress) : client.add(one.file, one.entryId, one.place, onProgress, id));
      if (!isWanted()) return;
      if (!answer.ok && answer.error === "deleted" && bareEntries && ["bare", "says"].includes(bareEntries.stateOf(one.entryId)) && oneMore(one.key)) {
        // The entry is there, so it was this photo that was deleted from it, and now they want it back.
        known = learn(known, [], [{ id }]);
        if ("unsent" in answer) await client.discard(answer.unsent);
        return void queue.add(one.key);
      }
    }
    if (answer.ok) {
      // Its small copy was made here, so it need not be loaded.
      const looked = await client.look(one.file);
      if (stopped) return;
      if (looked.ok) holdSmall(answer.photo.id, Promise.resolve(URL.createObjectURL(looked.small)));
      pace = STEADY;
      looks = 0;
      if (halted === "refused") halted = null;
      set({ arrived: new Map(album.arrived).set(answer.photo.id, one.key) });
      takeIn([answer.photo]);
      finish(one.key);
      // One that had failed got through, so the connection is back.
      if (missed.delete(one.key) && album.sending.some(({ retries }) => retries)) retryAll();
    } else if (answer.error === "paused") {
      queue.add(one.key);
    } else if (one.bare && UNREADABLE.includes(answer.error)) {
      if (oneMore(one.key)) return void queue.add(one.key);
      set({ unread: album.unread + 1 });
      finish(one.key);
    } else if (answer.error !== "discarded") {
      const retries = PASSING.includes(answer.error);
      missed.add(one.key);
      if (retries) pace = afterMiss(pace, answer.error === "unreachable" ? "silence" : "refusal");
      if (retries && givesUp(pace) && !halted) halted = "refused";
      change(one.key, { problem: retries ? COPY.retries : answer.message, retries });
      if (answer.error === "deleted") onStale();
    }
  }

  async function begin(added: readonly Sending[]) {
    set({ sending: [...album.sending, ...added] });
    remember();
    start(added);
    // Together, so that they come onto the line as one.
    const facts = new Map(await Promise.all(added.map(async ({ key, file }): Promise<[string, Sending["facts"]]> => {
      const said = await client.glance(file);
      if (!said.ok) return [key, undefined];
      const opened = !said.size && added.length <= FEW ? await client.look(file) : null;
      // A square is cut from the middle of whatever comes.
      const { width, height } = said.size ?? (opened?.ok ? opened.facts : { width: 1, height: 1 });
      return [key, { taken: said.taken, width, height }];
    })));
    set({ sending: album.sending.map((one) => (facts.has(one.key) ? { ...one, facts: facts.get(one.key) } : one)) });
  }

  // --- a few at a time, in the order they were picked ---

  const queue = new Set<string>();
  let running = 0;
  function start(some: readonly Sending[]) {
    const keys = new Set(some.map(({ key }) => key));
    for (const key of keys) queue.add(key);
    set({ sending: album.sending.map((one) => (keys.has(one.key) ? { ...one, problem: null, retries: false } : one)) });
    pump();
  }
  function pump() {
    while (running < MOST_AT_ONCE && !stopped && !halted && !holdsBack(pace)) {
      const next = album.sending.find(({ key }) => queue.has(key));
      if (!next) return;
      send(next);
    }
  }
  function send(one: Sending) {
    queue.delete(one.key);
    running++;
    void run(one).finally(() => {
      running--;
      if (album.sending.some(({ retries }) => retries)) retryLater();
      pump();
    });
  }

  let retrying: ReturnType<typeof setTimeout> | undefined;
  /** Not every lost connection says when it is back. So one photo goes ahead, a different one each time, and the rest follow once one arrives. */
  function retryLater() {
    if (retrying !== undefined || stopped || halted) return;
    retrying = setTimeout(() => {
      retrying = undefined;
      tellLeftOut();
      goAhead();
    }, againIn(looks++, againMs));
  }
  function goAhead() {
    const waiting = album.sending.filter(({ retries }) => retries);
    if (waiting.length === 0 || running >= MOST_AT_ONCE) return;
    const one = waiting[looks % waiting.length];
    change(one.key, { problem: null, retries: false });
    send(one);
  }
  function retryAll() {
    clearTimeout(retrying);
    retrying = undefined;
    tellLeftOut();
    if (isStopped()) return;
    // Once each time they come back, since what was full may have room by now.
    if (halted === "refused") return running === 0 ? goAhead() : undefined;
    pace = { ...pace, misses: 0 };
    start(album.sending.filter(({ retries }) => retries));
  }

  /** Left out by the person, though the server has not heard it yet. It may have such a photo already, with only its answer lost. */
  const leftOut = new Set<Unsent>();
  function tellLeftOut() {
    for (const unsent of leftOut) {
      void client.discard(unsent).then((answer) => {
        if (!answer.ok) return retryLater();
        leftOut.delete(unsent);
        takeIn([], [unsent]);
        void tidy();
      });
    }
    void tidy();
  }
  /** What was never asked for is not there, and deleting it would only leave a mark. */
  const mayBeEmpty = ({ entryId, bare }: Sending) => !album.photos.has(entryId) && (!bare || begun.has(entryId));
  const find = (key: string) => album.sending.find((one) => one.key === key);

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

  return {
    get: () => album,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** Reads what is new, and tries again what the network stopped. */
    refresh(): Promise<void> {
      if (stopped) return Promise.resolve();
      retryAll();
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
          readAgain = setTimeout(() => void this.refresh(), againMs);
        }
      })().finally(() => {
        reading = null;
        // A page closed while this was read.
        if (album.isRead && before !== closings) void this.refresh();
      });
      return reading;
    },

    /** The person's entries have come, or came again. */
    entriesRead() {
      entriesRead = true;
      void settleLost();
    },

    /**
     * Which of these are on the line already, or on their way there, or picked twice. A photo is
     * opened for it only when one of the same size is there, and then all of it is compared.
     */
    async alreadyThere(files: readonly Blob[]): Promise<ReadonlySet<Blob>> {
      const there = new Set<Blob>();
      const bySize = groupBy(known.items.values(), ({ bytes }) => bytes);
      const others = groupBy(album.sending.map(({ file }) => file), ({ size }) => size);
      for (const file of files) {
        const said = await client.glance(file);
        if (!said.ok) continue;
        const isPhoto = async (photo: Photo) => {
          // The first ones on the line have IDs that say nothing. The same size to the byte and the same second say enough.
          if (!isWorkedOut(photo.id)) return photo.taken?.from.second !== undefined && said.taken !== undefined && sameTiming({ start: photo.taken, end: null }, { start: said.taken, end: null });
          for (let nth = 0; nth < MOST_TIMES; nth++) if ((await client.idFor(file, photo.entryId, nth)) === photo.id) return true;
          return false;
        };
        const twins = others.get(file.size) ?? [];
        const isTwin = async (other: Blob) => {
          const its = await client.glance(other);
          return its.ok && its.print === said.print && client.sameFile(file, other);
        };
        if (await some(bySize.get(file.size) ?? [], isPhoto) || await some(twins, isTwin)) there.add(file);
        else others.set(file.size, [...twins, file]);
      }
      return there;
    },

    /** Puts photos on the line by themselves, each when it was. Gives back the entries they will be. */
    async addBare(photos: readonly { file: Blob; timing: EntryTiming }[]): Promise<{ id: string; timing: EntryTiming }[]> {
      const inUse = new Set(album.sending.map(({ entryId }) => entryId));
      const added: Sending[] = [];
      for (const { file, timing } of photos) {
        const entryId = await aloneId(file, inUse);
        inUse.add(entryId);
        added.push({ key: crypto.randomUUID(), entryId, file, place: 1, problem: null, bare: timing });
      }
      if (stopped) pending.write([...pending.read(), { entryId: NO_ENTRY, count: added.length, bare: true }]);
      else void begin(added);
      return added.map(({ entryId: id, bare }) => ({ id, timing: bare! }));
    },

    /** Puts photos aside until somebody says when they were. */
    putAside(files: readonly File[]) {
      if (stopped) return pending.write([...pending.read(), { entryId: NO_ENTRY, count: files.length, bare: true }]);
      set({ undated: [...album.undated, ...files] });
      remember();
    },
    /** The ones that were put aside. From here on they are the caller's to look after. */
    takeUndated(): readonly File[] {
      const { undated } = album;
      set({ undated: [] });
      remember();
      return undated;
    },
    /** The person has read how many could not be read. */
    forgetUnread() {
      set({ unread: 0 });
      remember();
    },

    /** Sends nothing more until `goOn`. What has arrived stays, and so does what is waiting. */
    stopSending() {
      if (album.sending.length === 0) return;
      halted = "stopped";
      clearTimeout(retrying);
      retrying = undefined;
      client.pause();
      set({});
    },
    goOn() {
      halted = null;
      pace = STEADY;
      looks = 0;
      // Also those that were not tried yet.
      start(album.sending.filter(({ key, problem, retries }) => retries || (!problem && queue.has(key))));
    },
    /** Drops everything that has not arrived. */
    leaveOut() {
      const all = album.sending;
      for (const one of all) {
        const unsent = unsentOf(one);
        if (unsent) leftOut.add(unsent);
        if (mayBeEmpty(one)) emptied.add(one.entryId);
      }
      queue.clear();
      progress.clear();
      halted = null;
      pace = STEADY;
      set({ sending: [] });
      remember();
      tellLeftOut();
    },

    /** Adds photos to an entry the server has, after the ones that are there. Gives back their keys. */
    add(entryId: string, files: readonly Blob[]): string[] {
      if (stopped) {
        pending.write([...pending.read(), { entryId, count: files.length }]);
        return [];
      }
      const there = [...(album.photos.get(entryId) ?? []), ...album.sending.filter((one) => one.entryId === entryId)];
      const first = placeAfter(there.map(({ place }) => place));
      const added = files.map((file, i): Sending =>
        ({ key: crypto.randomUUID(), entryId, file, place: first + i, problem: null }));
      void begin(added);
      return added.map(({ key }) => key);
    },
    retry(key: string) {
      const one = find(key);
      if (!one?.problem) return;
      if (halted || holdsBack(pace)) return this.goOn();
      start([one]);
    },
    /** Drops a photo that has not arrived, at once. */
    drop(key: string) {
      const one = find(key);
      const unsent = one && unsentOf(one);
      finish(key);
      if (unsent) leftOut.add(unsent);
      if (one && mayBeEmpty(one)) emptied.add(one.entryId);
      remember();
      tellLeftOut();
    },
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
    /** Waits until the server knows of a photo of this entry. False when none got that far. The person waits too, so one goes ahead of the queue. */
    hasOne: (entryId: string) => new Promise<boolean>((done) => {
      const waiting = album.sending.filter((one) => one.entryId === entryId);
      if (!album.photos.has(entryId) && waiting.length > 0 && waiting.every(({ key }) => queue.has(key))) send(waiting[0]);
      const look = () => {
        const theirs = album.sending.filter((one) => one.entryId === entryId);
        const isThere = album.photos.has(entryId) || theirs.some((one) => one.known);
        if (!isThere && !stopped && theirs.some((one) => !one.problem)) return;
        listeners.delete(look);
        done(isThere && !stopped);
      };
      listeners.add(look);
      look();
    }),
    /**
     * The entry is erased, and its photos with it. Unless the person did that here, they are told of
     * photos that were still on their way to it.
     */
    entryGone(entryId: string, wasErasedHere = false) {
      const theirs = album.sending.filter((one) => one.entryId === entryId);
      emptied.delete(entryId);
      halfSent.delete(entryId);
      if (theirs.length + (album.photos.get(entryId)?.length ?? 0) === 0 && !album.lost.some((one) => one.entryId === entryId)) return;
      for (const one of theirs) {
        const unsent = unsentOf(one);
        if (unsent) void client.discard(unsent);
      }
      const others = <T extends { entryId: string }>(all: readonly T[]) => all.filter((one) => one.entryId !== entryId);
      const untoldOf = wasErasedHere || theirs.length === 0 ? [] : [{ entryId: NO_ENTRY, count: theirs.length }];
      set({ sending: others(album.sending), lost: merge([...others(album.lost), ...untoldOf]) });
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
     * An address on this page for the full-size file, or null when it cannot be loaded. Only for a
     * photo someone opened: sending it is what costs, so opening it again does not send it again. `left` says
     * that they have gone on to something else, and what has not arrived by then is not waited for.
     */
    async full(id: string, left?: AbortSignal): Promise<string | null> {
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
      clearTimeout(retrying);
      clearTimeout(telling);
      closed.abort();
      for (const listener of listeners) listener();
      listeners.clear();
      for (const unsent of client.unsent()) void client.discard(unsent);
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
const groupByEntry = <T extends { entryId: string }>(all: Iterable<T>) => groupBy(all, ({ entryId }) => entryId);

/** Whether any of them is, asked one after another. */
async function some<T>(all: readonly T[], is: (one: T) => Promise<boolean>): Promise<boolean> {
  for (const one of all) if (await is(one)) return true;
  return false;
}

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

/** One line for each entry. */
function merge(lost: readonly Lost[]): Lost[] {
  const merged = new Map<string, Lost>();
  for (const one of lost) merged.set(one.entryId, { ...merged.get(one.entryId), ...one, count: (merged.get(one.entryId)?.count ?? 0) + one.count });
  return [...merged.values()];
}

function listsIn(storage: PhoneStorage, prefix: string): string[] {
  try {
    return Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "").filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}
