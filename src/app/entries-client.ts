// How screens read and save entries. It speaks the API in api/v1/API.md and
// keeps what the person typed until the server has it.

import {
  ENTRY_PROBLEMS, parseText, parseWhen, sameContent,
  type DeletedEntry, type Entry, type EntryContent, type EntryProblem,
} from "@/core/entry";
import { fromUnixMs } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";

/** What the client says when the server could not. */
const COPY = {
  unreachable: "Could not reach Kairoscope. You can try again.",
  unavailable: "Kairoscope is not working right now. You can try again.",
};

/** `error` is a code from API.md, or "unreachable" when no answer came. `message` can be shown as it is. */
export interface Failure {
  ok: false;
  error: string;
  message: string;
  /** With "changed_elsewhere": what the server has now. */
  entry?: Entry;
}
export type Answer<T> = ({ ok: true } & T) | Failure;
/** A failed save comes with the kept draft, to pass to `retry` or `discard`. */
export type SaveAnswer = { ok: true; entry: Entry } | (Failure & { unsaved: Unsaved });

/** Something the person typed that the server does not have yet. An entry can have several. */
export interface Unsaved {
  id: string;
  content: EntryContent;
  /** The entry it is an edit of, or null for a new one. */
  base: Entry | null;
  /**
   * What was sent for this draft. An answer can get lost after the save has landed, and this tells
   * the person's own save from someone else's.
   */
  sent: EntryContent[];
  /** Names the draft. It stays the same through retries. */
  draft: string;
  /** Names this one try. */
  attempt: string;
}

export interface Changes {
  entries: Entry[];
  deleted: DeletedEntry[];
  /** Pass it to the next `changes` to hear only what is new. */
  next: string;
}

type PhoneStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export interface EntriesClientOptions {
  /** Whose entries: `user.id` from /api/auth/get-session. Make a new client when that changes. */
  userId: string;
  storage?: PhoneStorage;
  fetch?: (path: string, init: RequestInit) => Promise<Response>;
}

/** Longest to wait for an answer, in ms. */
const WAIT = 20_000;
/** Enough to recognize our own lost saves, without filling the phone's storage. */
const MOST_SENT = 5;

export type EntriesClient = ReturnType<typeof createEntriesClient>;

export function createEntriesClient({
  userId,
  storage = window.localStorage,
  fetch: send = (path, init) => window.fetch(path, init),
}: EntriesClientOptions) {
  const kept = createKeeper(storage);
  // Filed by person, so what one typed is never offered to the next one to use this phone.
  const mine = `kairoscope.unsaved.${userId}.`;
  const keyOf = ({ id, draft }: Unsaved) => `${mine}${id}.${draft}`;
  const keep = (unsaved: Unsaved) => kept.write(keyOf(unsaved), unsaved);
  /** False once the person has discarded it, or typed something newer in its place. */
  const isKept = (unsaved: Unsaved) => kept.read<Unsaved>(keyOf(unsaved))?.attempt === unsaved.attempt;
  function forget(unsaved: Unsaved) {
    if (isKept(unsaved)) kept.remove(keyOf(unsaved));
  }

  /** `part` is what a good answer must hold. Without it nothing counts as saved. */
  async function ask<T>(method: string, path: string, part: keyof T & string, body?: object): Promise<Answer<T>> {
    let response: Response;
    let answer: unknown;
    try {
      response = await send(path, {
        method,
        headers: { "Kairoscope-User": userId, ...(body && { "Content-Type": "application/json" }) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(WAIT),
      });
      const text = await response.text();
      try {
        answer = JSON.parse(text);
      } catch {}
    } catch {
      return { ok: false, error: "unreachable", message: COPY.unreachable };
    }
    if (typeof answer === "object" && answer !== null) {
      if (response.ok && part in answer) return { ok: true, ...(answer as T) };
      const { error, message, entry } = answer as Partial<Failure>;
      if (error && message) return { ok: false, error, message, entry };
    }
    // Not our server's words, such as a page from the host.
    return { ok: false, error: "unavailable", message: COPY.unavailable };
  }

  const pathOf = (id: string) => `/api/v1/entries/${id}`;

  async function trySave(unsaved: Unsaved): Promise<SaveAnswer> {
    // Kept before anything can go wrong.
    keep(unsaved);
    const { id, content, base } = unsaved;

    // The same rules as the server's, but in the person's own zone.
    const text = parseText(content.name, content.words);
    if (!text.ok) return { ...refused(text.problem), unsaved };
    const when = parseWhen(content.timing, { zones: intlZones, now: fromUnixMs(Date.now()) }, base?.timing);
    if (!when.ok) return { ...refused(when.problem), unsaved };
    const clean: EntryContent = { ...text.value, timing: when.value };

    const sent = [...unsaved.sent.filter((other) => !sameContent(other, clean)), clean].slice(-MOST_SENT);
    let trying: Unsaved = { ...unsaved, sent };
    const put = () => {
      keep(trying);
      return ask<{ entry: Entry }>("PUT", pathOf(id), "entry", { ...clean, version: trying.base?.version ?? null });
    };
    let answer = await put();
    if (!answer.ok && answer.error === "changed_elsewhere" && answer.entry) {
      const { entry } = answer;
      if (isKept(trying) && sent.some((ours) => sameContent(ours, entry))) {
        // An earlier try of this draft did land. Nobody else changed it, so save on top of that.
        trying = { ...trying, base: entry };
        answer = await put();
      }
    }
    if (!answer.ok) return { ...answer, unsaved: trying };
    forget(trying);
    return answer;
  }

  return {
    /**
     * Creates an entry, or edits `base`, the entry the person was looking at. What they typed is kept
     * before it is sent, and forgotten once it is saved. After any failure it stays in `unsaved()`
     * until `retry` saves it or `discard` drops it: another save of the same entry leaves it alone.
     * Wait for the answer before saving the same entry again.
     */
    save: (id: string, content: EntryContent, base: Entry | null = null): Promise<SaveAnswer> =>
      trySave({ id, content, base, sent: [], draft: crypto.randomUUID(), attempt: crypto.randomUUID() }),

    /**
     * Tries a kept draft again, as it was or as the person has since changed it. After
     * "changed_elsewhere", pass the entry that came with it as `base` to put this one on top.
     */
    retry: (unsaved: Unsaved, content = unsaved.content, base = unsaved.base): Promise<SaveAnswer> =>
      trySave({ ...unsaved, content, base, attempt: crypto.randomUUID() }),

    /** Deletes an entry for good, along with anything typed for it until now that was not saved. */
    async remove(id: string): Promise<Answer<{ deleted: DeletedEntry }>> {
      const drafts = kept.all<Unsaved>(`${mine}${id}.`);
      const answer = await ask<{ deleted: DeletedEntry }>("DELETE", pathOf(id), "deleted");
      if (answer.ok) drafts.forEach(forget);
      return answer;
    },

    /**
     * Everything, or what changed since the `next` of an earlier answer. A save made meanwhile can be
     * newer than what this brings: keep the copy with the higher version, and what is deleted stays so.
     */
    async changes(since?: string): Promise<Answer<Changes>> {
      const entries = new Map<string, Entry>();
      const deleted = new Map<string, DeletedEntry>();
      let next = since;
      for (;;) {
        const query = next === undefined ? "" : `?since=${encodeURIComponent(next)}`;
        const page = await ask<Changes & { more: boolean }>("GET", `/api/v1/entries${query}`, "entries");
        if (!page.ok) return page;
        // Something that changes while the pages are read comes again on a later one.
        for (const entry of page.entries) entries.set(entry.id, entry);
        for (const gone of page.deleted) {
          entries.delete(gone.id);
          deleted.set(gone.id, gone);
        }
        next = page.next;
        if (!page.more) return { ok: true, entries: [...entries.values()], deleted: [...deleted.values()], next };
      }
    },

    /** What this person typed that is not saved, from this visit or an earlier one. */
    unsaved: (): Unsaved[] => kept.all<Unsaved>(mine),

    /** Forgets something unsaved, because the person said to. */
    discard: (unsaved: Unsaved) => kept.remove(keyOf(unsaved)),
  };
}

const refused = (problem: EntryProblem): Failure => ({
  ok: false,
  error: problem,
  message: ENTRY_PROBLEMS[problem],
});

/** JSON in the phone's storage. What storage will not take, such as when it is full, is held in memory. */
function createKeeper(storage: PhoneStorage) {
  const memory = new Map<string, string>();

  function read<T>(key: string): T | null {
    try {
      return JSON.parse(memory.get(key) ?? storage.getItem(key) ?? "null") as T | null;
    } catch {
      return null;
    }
  }
  return {
    read,
    write(key: string, value: object) {
      const text = JSON.stringify(value);
      try {
        storage.setItem(key, text);
        memory.delete(key);
      } catch {
        memory.set(key, text);
      }
    },
    remove(key: string) {
      memory.delete(key);
      try {
        storage.removeItem(key);
      } catch {}
    },
    all<T>(prefix: string): T[] {
      const keys = new Set(memory.keys());
      try {
        for (let index = 0; index < storage.length; index++) keys.add(storage.key(index) ?? "");
      } catch {}
      return [...keys]
        .filter((key) => key.startsWith(prefix))
        .map((key) => read<T>(key))
        .filter((value) => value !== null);
    },
  };
}
