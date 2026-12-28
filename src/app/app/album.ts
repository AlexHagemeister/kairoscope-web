// A person's photos on this page: which entry has which, the ones still on their way, and the small
// copies that have been loaded. person.ts makes one for whoever is signed in, and stops it when they
// leave. Nothing of a photo stays on the phone after that.

import { learn, NOTHING_KNOWN, type Known } from "@/core/entry";
import type { Photo } from "@/core/photo";
import type { OnProgress, PhotosClient } from "../photos-client";

/** A photo on its way to an entry. */
export interface Sending {
  key: string;
  entryId: string;
  file: Blob;
  place: number;
  /** From 0 to 1. */
  sent: number;
  /** Why it stopped, or null while it is moving. */
  problem: string | null;
}

/** What a closed page cut off: photos that never reached this entry. */
export interface Lost {
  entryId: string;
  count: number;
}

export interface Album {
  photos: ReadonlyMap<string, readonly Photo[]>;
  sending: readonly Sending[];
  lost: readonly Lost[];
}

type Client = Pick<PhotosClient, "look" | "add" | "retry" | "discard" | "unsent" | "remove" | "changes" | "links">;
type PhoneStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

interface Options {
  userId: string;
  client: Client;
  storage?: PhoneStorage;
  load?: (url: string) => Promise<Blob>;
  hold?: Hold;
  whenFree?: WhenFree;
}

/** The network's fault, so it is worth another try without being asked. */
const PASSING = ["unreachable", "unavailable"];
/** Small copies held at once. About 100 KB each. */
const MOST_HELD = 150;

/** After a failed read of what is new. */
const AGAIN_MS = 15_000;

const loadBlob = async (url: string) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(String(response.status));
  return response.blob();
};

export type AlbumStore = ReturnType<typeof createAlbum>;

export function createAlbum({
  userId, client, storage = window.localStorage, load = loadBlob, hold: holdName = hold, whenFree: whenNameFree = whenFree,
}: Options) {
  let known: Known<Photo> = NOTHING_KNOWN;
  let next: string | undefined;
  let stopped = false;
  let reading: Promise<void> | null = null;
  let again: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const held = new Map<string, Promise<string>>();
  // Each page keeps its own list, because another one may be sending photos right now.
  const lists = `kairoscope.photos-sending.${userId}.`;
  const pending = createPending(storage, lists + crypto.randomUUID());
  const closed = new AbortController();
  let album: Album = { photos: new Map(), sending: [], lost: [] };

  function set(change: Partial<Album>) {
    if (stopped) return;
    album = { ...album, ...change };
    for (const listener of listeners) listener();
  }

  function takeIn(photos: readonly Photo[], deleted: readonly { id: string }[] = []) {
    const learned = learn(known, photos, deleted);
    if (learned === known) return;
    known = learned;
    const byEntry = groupByEntry(known.items.values());
    for (const some of byEntry.values()) some.sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1));
    for (const { id } of deleted) letGo(id);
    set({ photos: byEntry });
  }

  function change(key: string, to: Partial<Sending>) {
    set({ sending: album.sending.map((one) => (one.key === key ? { ...one, ...to } : one)) });
  }
  function finish(key: string) {
    set({ sending: album.sending.filter((one) => one.key !== key) });
    remember();
  }
  /** So that the next visit can say what a closed page cut off. */
  function remember() {
    const now = groupByEntry(album.sending);
    pending.write([...album.lost, ...[...now].map(([entryId, { length }]) => ({ entryId, count: length }))]);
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
      set({ lost: merge([...album.lost, ...lost]) });
      remember();
    });
  }

  const unsentOf = ({ file, entryId }: Sending) => client.unsent().find((one) => one.file === file && one.entryId === entryId);

  async function run(one: Sending) {
    const onProgress: OnProgress = (sent) => change(one.key, { sent });
    const before = unsentOf(one);
    change(one.key, { problem: null });
    const answer = await (before ? client.retry(before, onProgress) : client.add(one.file, one.entryId, one.place, onProgress));
    if (stopped || !album.sending.some(({ key }) => key === one.key)) return;
    if (answer.ok) {
      // Its small copy was made here, so it need not be loaded.
      const looked = await client.look(one.file);
      if (stopped) return;
      if (looked.ok) held.set(answer.photo.id, Promise.resolve(URL.createObjectURL(looked.small)));
      takeIn([answer.photo]);
      finish(one.key);
    } else if (answer.error !== "discarded") {
      // Whoever dropped it takes it off the list, once the server knows.
      failed.set(one.key, answer.error);
      change(one.key, { problem: answer.message, sent: 0 });
    }
  }
  const failed = new Map<string, string>();
  /** Left out by the person, though the server may not have heard it yet. */
  const dropped = new Set<string>();
  const find = (key: string) => album.sending.find((one) => one.key === key);

  function letGo(id: string) {
    void held.get(id)?.then(URL.revokeObjectURL, () => {});
    held.delete(id);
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
      for (const one of album.sending) {
        if (one.problem && dropped.has(one.key)) void this.drop(one.key);
        else if (one.problem && PASSING.includes(failed.get(one.key)!)) void run(one);
      }
      clearTimeout(again);
      reading ??= (async () => {
        const answer = await client.changes(next);
        if (stopped) return;
        if (answer.ok) {
          next = answer.next;
          takeIn(answer.photos, answer.deleted);
        } else {
          if (answer.error === "bad_since") next = undefined;
          // Being signed out is for person.ts to notice, and it stops this.
          again = setTimeout(() => void this.refresh(), AGAIN_MS);
        }
      })().finally(() => (reading = null));
      return reading;
    },

    /** Adds photos to an entry the server has, after the ones that are there. */
    add(entryId: string, files: readonly Blob[]) {
      if (stopped) return pending.write([...pending.read(), { entryId, count: files.length }]);
      const there = [...(album.photos.get(entryId) ?? []), ...album.sending.filter((one) => one.entryId === entryId)];
      const last = there.reduce((most, { place }) => Math.max(most, Math.floor(place)), 0);
      const added = files.map((file, i): Sending =>
        ({ key: crypto.randomUUID(), entryId, file, place: last + 1 + i, sent: 0, problem: null }));
      set({ sending: [...album.sending, ...added] });
      remember();
      for (const one of added) void run(one);
    },
    retry(key: string) {
      const one = find(key);
      if (!one?.problem) return;
      dropped.delete(key);
      void run(one);
    },
    /** Drops a photo that has not arrived. */
    async drop(key: string) {
      const one = find(key);
      if (!one) return;
      dropped.add(key);
      const unsent = unsentOf(one);
      const answer = unsent ? await client.discard(unsent) : { ok: true as const };
      if (answer.ok) finish(key);
      else change(key, { problem: answer.message });
    },
    /** What the server said of a photo, such as where it stands now. */
    takeIn: (photo: Photo) => takeIn([photo]),
    /** Erases a photo for good. */
    async remove(id: string) {
      const answer = await client.remove(id);
      if (answer.ok) takeIn([], [answer.deleted]);
      return answer;
    },
    /** The entry is erased, and its photos with it. */
    entryGone(entryId: string) {
      const theirs = album.sending.filter((one) => one.entryId === entryId);
      if (theirs.length + (album.photos.get(entryId)?.length ?? 0) === 0 && !album.lost.some((one) => one.entryId === entryId)) return;
      for (const one of theirs) {
        const unsent = unsentOf(one);
        if (unsent) void client.discard(unsent);
      }
      const others = <T extends { entryId: string }>(all: readonly T[]) => all.filter((one) => one.entryId !== entryId);
      set({ sending: others(album.sending), lost: others(album.lost) });
      remember();
      takeIn([], (album.photos.get(entryId) ?? []).map(({ id }) => ({ id })));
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
      const loading = linkTo(id).then(load).then((blob) => {
        if (stopped) throw new Error("Signed out");
        return URL.createObjectURL(blob);
      });
      held.set(id, loading);
      loading.catch(() => held.get(id) === loading && held.delete(id));
      if (held.size > MOST_HELD) letGo(held.keys().next().value!);
      return loading;
    },
    /** An address for the full-size file. Only for a photo someone opened: sending it is what costs. */
    async full(id: string): Promise<string | null> {
      const answer = await client.links("full", [id]);
      return answer.ok ? (answer.links[id]?.url ?? null) : null;
    },

    /** The person has read what was cut off from this entry. */
    forgetLost(entryId: string) {
      set({ lost: album.lost.filter((one) => one.entryId !== entryId) });
      remember();
    },

    /** Nothing of this person's is held from here on. */
    stop() {
      stopped = true;
      clearTimeout(again);
      closed.abort();
      listeners.clear();
      for (const unsent of client.unsent()) void client.discard(unsent);
      for (const id of [...held.keys()]) letGo(id);
    },
  };
}

function groupByEntry<T extends { entryId: string }>(all: Iterable<T>): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const one of all) {
    const group = groups.get(one.entryId);
    if (group) group.push(one);
    else groups.set(one.entryId, [one]);
  }
  return groups;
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
  const counts = new Map<string, number>();
  for (const { entryId, count } of lost) counts.set(entryId, (counts.get(entryId) ?? 0) + count);
  return [...counts].map(([entryId, count]) => ({ entryId, count }));
}

function listsIn(storage: PhoneStorage, prefix: string): string[] {
  try {
    return Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "").filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}
