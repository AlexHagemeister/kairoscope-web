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

/** Something the person typed that the server does not have yet. */
export interface Unsaved {
  id: string;
  content: EntryContent;
  /** The entry it is an edit of, or null for a new one. */
  base: Entry | null;
  /** Versions of it that were sent and may have arrived, though no answer came back. */
  sent: EntryContent[];
}

export interface Changes {
  entries: Entry[];
  deleted: DeletedEntry[];
  /** Pass it to the next `changes` to hear only what is new. */
  next: string;
}

export interface EntriesClientOptions {
  /** Whose entries. What one person typed is never offered to the next one to use this phone. */
  userId: string;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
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
  const prefix = `kairoscope.unsaved.${userId}.`;
  /** Holds what storage would not take, such as when it is full. */
  const memory = new Map<string, Unsaved>();

  function recall(id: string): Unsaved | null {
    const held = memory.get(id);
    if (held) return held;
    try {
      return JSON.parse(storage.getItem(prefix + id) ?? "null") as Unsaved | null;
    } catch {
      return null;
    }
  }
  function keep(unsaved: Unsaved) {
    try {
      storage.setItem(prefix + unsaved.id, JSON.stringify(unsaved));
      memory.delete(unsaved.id);
    } catch {
      memory.set(unsaved.id, unsaved);
    }
  }
  function discard(id: string) {
    memory.delete(id);
    try {
      storage.removeItem(prefix + id);
    } catch {}
  }

  const turns = new Map<string, Promise<unknown>>();
  /** Requests for one entry go one at a time, so an older save cannot land on a newer one. */
  function inTurn<T>(id: string, run: () => Promise<T>): Promise<T> {
    const mine = (turns.get(id) ?? Promise.resolve()).then(run);
    // Nothing in here throws, and if something ever did, the next one still goes.
    const settled = mine.then(() => {}, () => {}).then(() => {
      if (turns.get(id) === settled) turns.delete(id);
    });
    turns.set(id, settled);
    return mine;
  }

  async function ask<T>(method: string, path: string, body?: object): Promise<Answer<T>> {
    let response: Response;
    let answer: unknown;
    try {
      response = await send(path, {
        method,
        headers: body && { "Content-Type": "application/json" },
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
      if (response.ok) return { ok: true, ...(answer as T) };
      const { error, message, entry } = answer as Partial<Failure>;
      if (error && message) return { ok: false, error, message, entry };
    }
    // Not our server's words, such as a page from the host.
    return { ok: false, error: "unavailable", message: COPY.unavailable };
  }

  const pathOf = (id: string) => `/api/v1/entries/${id}`;

  /**
   * Creates an entry, or edits `base`, the entry the person was looking at. What they typed is kept
   * before it is sent, and forgotten once it is saved. After any failure it is in `unsaved()`.
   */
  function save(id: string, content: EntryContent, base: Entry | null = null): Promise<Answer<{ entry: Entry }>> {
    keep({ id, content, base, sent: recall(id)?.sent ?? [] });
    return inTurn(id, () => sendSave(id, content, base));
  }

  async function sendSave(id: string, content: EntryContent, base: Entry | null): Promise<Answer<{ entry: Entry }>> {
    // The same rules as the server's, but in the person's own zone.
    const text = parseText(content.name, content.words);
    if (!text.ok) return refused(text.problem);
    const when = parseWhen(content.timing, { zones: intlZones, now: fromUnixMs(Date.now()) }, base?.timing);
    if (!when.ok) return refused(when.problem);
    const clean: EntryContent = { ...text.value, timing: when.value };

    // Something newer may be waiting behind this one. Keep that, and note what is being sent.
    const kept = recall(id) ?? { id, content, base, sent: [] };
    const attempts = [...kept.sent.filter((other) => !sameContent(other, clean)), clean].slice(-MOST_SENT);
    keep({ ...kept, sent: attempts });

    const put = (version: number | null) => ask<{ entry: Entry }>("PUT", pathOf(id), { ...clean, version });
    let answer = await put(base?.version ?? null);
    if (!answer.ok && answer.error === "changed_elsewhere" && answer.entry) {
      // If what is there is an earlier save of ours whose answer got lost,
      // nobody else changed it. Save on top of it.
      const { entry } = answer;
      if (attempts.some((attempt) => sameContent(attempt, entry))) answer = await put(entry.version);
    }
    if (answer.ok) {
      // The person may have typed more while this one was on its way.
      const now = recall(id);
      if (now && sameContent(now.content, content)) discard(id);
    }
    return answer;
  }

  return {
    save,

    /** Deletes an entry for good, along with anything typed for it that was not saved. */
    remove: (id: string): Promise<Answer<{ deleted: DeletedEntry }>> =>
      inTurn(id, async () => {
        const answer = await ask<{ deleted: DeletedEntry }>("DELETE", pathOf(id));
        if (answer.ok) discard(id);
        return answer;
      }),

    /** Everything, or what changed since the `next` of an earlier answer. */
    async changes(since?: string): Promise<Answer<Changes>> {
      const entries = new Map<string, Entry>();
      const deleted = new Map<string, DeletedEntry>();
      let next = since;
      for (;;) {
        const query = next === undefined ? "" : `?since=${encodeURIComponent(next)}`;
        const page = await ask<Changes & { more: boolean }>("GET", `/api/v1/entries${query}`);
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
    unsaved(): Unsaved[] {
      const ids = new Set(memory.keys());
      try {
        for (let index = 0; index < storage.length; index++) {
          const key = storage.key(index);
          if (key?.startsWith(prefix)) ids.add(key.slice(prefix.length));
        }
      } catch {}
      return [...ids].map(recall).filter((unsaved) => unsaved !== null);
    },

    /** Forgets something unsaved, because the person said to. */
    discard,
  };
}

const refused = (problem: EntryProblem): Failure => ({
  ok: false,
  error: problem,
  message: ENTRY_PROBLEMS[problem],
});
