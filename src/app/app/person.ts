// Who is signed in, and their entries. The line and the account control both read it from here.
//
// Entries live in memory only, so signing out leaves none on the phone. What the person typed and has
// not saved is the client's to keep (entries-client.ts).

import { useSyncExternalStore } from "react";
import { learn, NOTHING_KNOWN, without, type DeletedEntry, type Entry, type Known } from "@/core/entry";
import { createEntriesClient, type EntriesClient, type Unsaved } from "../entries-client";
import { createPhotosClient, type PhotosClient } from "../photos-client";
import { createAlbum, type Album, type AlbumStore } from "./album";
import { rememberPerson } from "./typed-early";

const COPY = {
  finding: "Finding your entries.",
  notReached: "Could not reach your entries. Trying again.",
  nobodyReached: "Could not reach Kairoscope. Trying again.",
  signedOut: "You were signed out.",
};

/** "none" is a place with no signing in, such as a preview. */
export type Where = "asking" | "none" | "out" | "in";

export interface Person {
  where: Where;
  userId: string | null;
  entries: ReadonlyMap<string, Entry>;
  /** "out" only because nobody could be asked. They may well be signed in. */
  unreached: boolean;
  /** What to tell the person about their entries, if anything. */
  note: string | null;
  /** How this person saves and deletes. Null when nobody is signed in. */
  mine: Mine | null;
}

/** What is made for one person, and dropped when they leave. */
export interface Mine {
  entries: EntriesClient;
  photos: PhotosClient;
  album: AlbumStore;
}

/** What this needs of a person's client. */
type Client = Pick<EntriesClient, "changes" | "thrown" | "settleThrown">;

const NOBODY: Person = { where: "asking", unreached: false, userId: null, entries: NOTHING_KNOWN.items, note: null, mine: null };

/** An answer to "who is signed in?", or null when none came. */
export type Who = { where: "none" | "out" } | { where: "in"; userId: string } | null;

/** After a failure, how long until the next try. The last one repeats. */
const TRY_AGAIN_MS = [2_000, 5_000, 15_000, 60_000];
/** A wait longer than this is explained. */
const SLOW_MS = 1_500;

interface Options {
  ask: () => Promise<Who>;
  clientFor: (userId: string) => Client;
  mineFor?: (userId: string, entries: Client) => Mine;
  tryAgainMs?: readonly number[];
  /** Told who is signed in, and null once nobody is. Not told while that is only unknown. */
  onKnown?: (userId: string | null) => void;
}

export function createPerson({ ask, clientFor, mineFor, tryAgainMs = TRY_AGAIN_MS, onKnown = () => {} }: Options) {
  let person = NOBODY;
  let client: Client | null = null;
  let known: Known<Entry> = NOTHING_KNOWN;
  let next: string | undefined;
  /** What was known when the server lost the place. It is shown until everything has been read again. */
  let old: Known<Entry> | null = null;
  /** This person's entries have come at least once, even if there were none. */
  let haveRead = false;
  let failures = 0;
  let again: ReturnType<typeof setTimeout> | undefined;
  /** Goes up with every question, so an answer that has been overtaken is dropped. */
  let question = 0;
  const listeners = new Set<() => void>();

  function set(change: Partial<Person>) {
    person = { ...person, ...change };
    for (const listener of listeners) listener();
  }

  /** What is known, but for what was thrown away and may still be on the server. */
  function onTheLine(): Person["entries"] {
    const thrown = client?.thrown() ?? [];
    return thrown.some((id) => known.items.has(id)) ? new Map([...known.items].filter(([id]) => !thrown.includes(id))) : known.items;
  }

  /** From here on nothing of this person's is held, and nothing on its way will be let in. */
  function forget(where: Where, note: string | null = null) {
    question++;
    clearTimeout(again);
    person.mine?.album.stop();
    client = null;
    known = NOTHING_KNOWN;
    next = undefined;
    old = null;
    haveRead = false;
    if (where === "out") onKnown(null);
    set({ ...NOBODY, where, note });
  }

  function tryLater() {
    clearTimeout(again);
    const wait = tryAgainMs[Math.min(failures, tryAgainMs.length - 1)];
    failures++;
    again = setTimeout(refresh, wait);
  }

  /** Asks who is signed in, and what is new of theirs. */
  async function refresh() {
    const mine = ++question;
    clearTimeout(again);
    const who = await ask();
    if (mine !== question) return;
    if (!who) {
      // Someone whose entries are here stays signed in until the server says otherwise.
      if (person.where === "asking" || person.where === "out") set({ where: "out", unreached: person.unreached || person.where === "asking", note: COPY.nobodyReached });
      else if (person.where === "in" && !haveRead) set({ note: COPY.notReached });
      return tryLater();
    }
    if (who.where !== "in") {
      failures = 0;
      // Out without having asked for it: the line just emptied, so say why.
      const wasIn = person.where === "in" || person.note === COPY.signedOut;
      return forget(who.where, wasIn ? COPY.signedOut : null);
    }
    if (who.userId !== person.userId || !client) {
      forget("in");
      client = clientFor(who.userId);
      onKnown(who.userId);
      set({ userId: who.userId, mine: mineFor?.(who.userId, client) ?? null });
    }
    // Photos are read apart from entries, and neither waits for the other but to delete something.
    void person.mine?.album.refresh();
    await read(client);
  }

  /** Has the server delete what was thrown away. Only right after a read, which says whether it was kept since. */
  async function settle(from: Client): Promise<boolean> {
    const album = person.mine?.album;
    if (!album) return false;
    const { ok, deleted } = await from.settleThrown(known.items, album.has);
    if (client !== from) return false;
    // The server can be reached, so the next one need not wait long.
    if (deleted.length > 0) failures = 0;
    known = learn(known, [], deleted);
    for (const { id } of deleted) album.entryGone(id);
    set({ entries: onTheLine() });
    return ok;
  }

  async function read(from: Client) {
    const mine = ++question;
    const slow = setTimeout(() => {
      if (mine === question && !haveRead && !person.note) set({ note: COPY.finding });
    }, SLOW_MS);
    // Whether something thrown away was kept since is read last, so that it is as new as can be when
    // the deletion goes out. Without its photos it is not known whether it has any.
    const isThrown = from.thrown().length > 0;
    // What is on the line comes before that, so the first read does not wait.
    const isFirst = !haveRead;
    const canSettle = isThrown && !isFirst && (await person.mine?.album.refresh()) === true;
    const answer = await from.changes(next);
    clearTimeout(slow);
    if (mine !== question) return;
    if (answer.ok) {
      haveRead = true;
      // What came or went since then still counts.
      if (old) known = without(known, old);
      old = null;
      known = learn(known, answer.entries, answer.deleted);
      // Photos still on their way to something deleted elsewhere have nowhere to go.
      for (const { id } of answer.deleted) person.mine?.album.entryGone(id);
      next = answer.next;
      set({ entries: onTheLine(), note: null });
      // Thrown away while this was read: that asks again by itself.
      const isSettled = !isThrown || (canSettle && (await settle(from)));
      if (mine !== question) return;
      if (isSettled || isFirst) failures = 0;
      if (!isSettled) tryLater();
      return;
    }
    if (answer.error === "signed_out" || answer.error === "another_person") {
      forget("out", COPY.signedOut);
    } else if (answer.error === "bad_since") {
      // From the beginning, and what does not come back is gone.
      old = known;
      next = undefined;
    } else if (!haveRead) {
      // Later failures are not worth a word: what was read is still on the line.
      set({ note: COPY.notReached });
    }
    tryLater();
  }

  return {
    get: () => person,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refresh,
    /** What a save or a deletion here was answered with. The next read brings it again, and changes nothing. */
    takeIn(mine: Mine, { entry, deleted }: { entry?: Entry; deleted?: DeletedEntry }) {
      // Someone else may have signed in while the answer was on its way.
      if (person.mine !== mine) return;
      known = learn(known, entry ? [entry] : [], deleted ? [deleted] : []);
      if (deleted) mine.album.entryGone(deleted.id);
      set({ entries: onTheLine() });
    },
    /** The person threw away what they typed. If the server may have it, the line finds out what is so. */
    throwAway(mine: Mine, unsaved: Unsaved) {
      mine.entries.throwAway(unsaved, person.mine === mine ? known.items.get(unsaved.id) : undefined, mine.album.has(unsaved.id));
      if (person.mine !== mine || unsaved.sent.length === 0) return;
      set({ entries: onTheLine() });
      void refresh();
    },
    /** The person signed out here. */
    leave: () => forget("out"),
    /** The page came back from the browser's memory, and may be another person's by now. */
    returned() {
      forget("asking");
      return refresh();
    },
    stop() {
      question++;
      clearTimeout(again);
    },
  };
}

async function whoIsThere(): Promise<Who> {
  // Twice, since one dropped request should not tell someone they are signed out.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch("/api/auth/get-session", { signal: AbortSignal.timeout(4000) });
      // Previews answer 404: there is no signing in there.
      if (response.status === 404) return { where: "none" };
      if (!response.ok) continue;
      const session: { user?: { id?: string } } | null = await response.json();
      return session?.user?.id ? { where: "in", userId: session.user.id } : { where: "out" };
    } catch {}
  }
  return null;
}

// One for the page, like the session it mirrors. It asks nothing until a screen looks at it.
const shared = createPerson({
  ask: whoIsThere,
  onKnown: rememberPerson,
  clientFor: (userId) => createEntriesClient({ userId }),
  mineFor(userId, entries) {
    const photos = createPhotosClient({ userId });
    return { entries: entries as EntriesClient, photos, album: createAlbum({ userId, client: photos, onDeleted: () => void shared.refresh() }) };
  },
});
let watchers = 0;
let watching: AbortController | null = null;

function subscribe(listener: () => void) {
  const unsubscribe = shared.subscribe(listener);
  if (watchers++ === 0) {
    watching = new AbortController();
    const { signal } = watching;
    document.addEventListener("visibilitychange", () => void (document.hidden || shared.refresh()), { signal });
    window.addEventListener("online", () => void shared.refresh(), { signal });
    window.addEventListener("pageshow", (event) => void (event.persisted && shared.returned()), { signal });
    void shared.refresh();
  }
  return () => {
    unsubscribe();
    if (--watchers > 0) return;
    watching?.abort();
    shared.stop();
  };
}

export const usePerson = (): Person => useSyncExternalStore(subscribe, shared.get, () => NOBODY);
export const leave = shared.leave;
export const takeIn = shared.takeIn;
export const throwAway = shared.throwAway;

const EMPTY_ALBUM: Album = { photos: new Map(), sending: [], lost: [] };
const nothing = () => () => {};
export const useAlbum = (album: AlbumStore | undefined): Album =>
  useSyncExternalStore(album?.subscribe ?? nothing, album?.get ?? (() => EMPTY_ALBUM), () => EMPTY_ALBUM);
