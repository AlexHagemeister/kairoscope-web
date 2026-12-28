// Who is signed in, and their entries. The line and the account control both read it from here.
//
// Entries live in memory only, so signing out leaves none on the phone. What the person typed and has
// not saved is the client's to keep (entries-client.ts).

import { useSyncExternalStore } from "react";
import { learn, NOTHING_KNOWN, type Entry, type Known } from "@/core/entry";
import { createEntriesClient, type EntriesClient } from "../entries-client";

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
  /** What to tell the person about their entries, if anything. */
  note: string | null;
}

const NOBODY: Person = { where: "asking", userId: null, entries: NOTHING_KNOWN.entries, note: null };

/** An answer to "who is signed in?", or null when none came. */
export type Who = { where: "none" | "out" } | { where: "in"; userId: string } | null;

/** After a failure, how long until the next try. The last one repeats. */
const TRY_AGAIN_MS = [2_000, 5_000, 15_000, 60_000];
/** A wait longer than this is explained. */
const SLOW_MS = 1_500;

interface Options {
  ask: () => Promise<Who>;
  clientFor: (userId: string) => Pick<EntriesClient, "changes">;
  tryAgainMs?: readonly number[];
}

export function createPerson({ ask, clientFor, tryAgainMs = TRY_AGAIN_MS }: Options) {
  let person = NOBODY;
  let client: Pick<EntriesClient, "changes"> | null = null;
  let known: Known = NOTHING_KNOWN;
  let next: string | undefined;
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

  /** From here on nothing of this person's is held, and nothing on its way will be let in. */
  function forget(where: Where, note: string | null = null) {
    question++;
    clearTimeout(again);
    client = null;
    known = NOTHING_KNOWN;
    next = undefined;
    haveRead = false;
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
      if (person.where === "asking" || person.where === "out") set({ where: "out", note: COPY.nobodyReached });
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
      set({ userId: who.userId });
    }
    await read(client);
  }

  async function read(from: Pick<EntriesClient, "changes">) {
    const mine = ++question;
    const slow = setTimeout(() => {
      if (mine === question && !haveRead && !person.note) set({ note: COPY.finding });
    }, SLOW_MS);
    const answer = await from.changes(next);
    clearTimeout(slow);
    if (mine !== question) return;
    if (answer.ok) {
      failures = 0;
      haveRead = true;
      known = learn(known, answer);
      next = answer.next;
      return set({ entries: known.entries, note: null });
    }
    if (answer.error === "signed_out" || answer.error === "another_person") {
      forget("out", COPY.signedOut);
    } else if (answer.error === "bad_since") {
      // From the beginning, and what does not come back is gone.
      known = NOTHING_KNOWN;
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
const shared = createPerson({ ask: whoIsThere, clientFor: (userId) => createEntriesClient({ userId }) });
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
