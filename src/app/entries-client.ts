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
  discarded: "That was not saved.",
};

/**
 * `error` is a code from API.md, "unreachable" when no answer came, or "discarded" when the person
 * dropped it before it was sent. `message` can be shown as it is.
 */
export interface Failure {
  ok: false;
  error: string;
  message: string;
  /** With "changed_elsewhere": what the server has now. */
  entry?: Entry;
}
export type Answer<T> = ({ ok: true } & T) | Failure;

/** Something the person typed that the server does not have yet. An entry can have several, from several tabs. */
export interface Unsaved {
  id: string;
  content: EntryContent;
  /** The entry it is an edit of, or null for a new one. */
  base: Entry | null;
  /** Which call to `save` it is from. */
  token: string;
}

/** What this phone sent for an entry, to tell its own saves from someone else's when an answer was lost. */
interface History {
  sent: EntryContent[];
  /** The newest version known to be one of its own. */
  version: number;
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
  const draftsOf = (id: string) => `kairoscope.unsaved.${userId}.${id}`;
  const draftKey = ({ id, token }: Unsaved) => `${draftsOf(id)}.${token}`;
  const historyKey = (id: string) => `kairoscope.sent.${userId}.${id}`;

  /** The draft this client wrote last for each entry. Its next save replaces that one and no other. */
  const current = new Map<string, Unsaved>();
  /** Counts up when `current` is discarded, so saves still waiting know not to go. */
  const discards = new Map<string, number>();
  /** Requests for one entry go one at a time, so an older save cannot land on a newer one. */
  const queues = new Map<string, { length: number; last: Promise<unknown> }>();

  function inTurn<T>(id: string, run: () => Promise<T>): Promise<T> {
    const queue = queues.get(id) ?? { length: 0, last: Promise.resolve() };
    queues.set(id, queue);
    queue.length++;
    const mine = queue.last.then(run).finally(() => {
      if (--queue.length === 0) queues.delete(id);
    });
    // `run` does not throw, and if it ever did, the next one would still go.
    queue.last = mine.catch(() => {});
    return mine;
  }

  function forget(draft: Unsaved) {
    kept.remove(draftKey(draft));
    if (current.get(draft.id)?.token === draft.token) current.delete(draft.id);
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

  async function sendSave(draft: Unsaved, discarded: () => boolean): Promise<Answer<{ entry: Entry }>> {
    const { id, content, base } = draft;
    const dropped: Failure = { ok: false, error: "discarded", message: COPY.discarded };
    if (discarded()) return dropped;

    // The same rules as the server's, but in the person's own zone.
    const text = parseText(content.name, content.words);
    if (!text.ok) return refused(text.problem);
    const when = parseWhen(content.timing, { zones: intlZones, now: fromUnixMs(Date.now()) }, base?.timing);
    if (!when.ok) return refused(when.problem);
    const clean: EntryContent = { ...text.value, timing: when.value };

    const before = kept.read<History>(historyKey(id)) ?? { sent: [], version: 0 };
    const sent = [...before.sent.filter((other) => !sameContent(other, clean)), clean].slice(-MOST_SENT);
    const put = (version: number) => {
      kept.write(historyKey(id), { sent, version } satisfies History);
      return ask<{ entry: Entry }>("PUT", pathOf(id), "entry", { ...clean, version: version || null });
    };
    let answer = await put(Math.max(base?.version ?? 0, before.version));
    if (!answer.ok && answer.error === "changed_elsewhere" && answer.entry) {
      // If what is there is an earlier save of ours whose answer got lost,
      // nobody else changed it. Save on top of it.
      const { entry } = answer;
      if (sent.some((ours) => sameContent(ours, entry))) {
        if (discarded()) return dropped;
        answer = await put(entry.version);
      }
    }
    if (answer.ok) {
      forget(draft);
      // Saves waiting behind this one were typed on top of it.
      const waiting = (queues.get(id)?.length ?? 0) > 1;
      if (waiting) kept.write(historyKey(id), { sent: [], version: answer.entry.version } satisfies History);
      else kept.remove(historyKey(id));
    }
    return answer;
  }

  return {
    /**
     * Creates an entry, or edits `base`, the entry the person was looking at. What they typed is kept
     * before it is sent, and forgotten once it is saved. After any failure it is in `unsaved()`.
     * To carry on with something from there, pass it as `resumed`, and this takes its place.
     */
    save(
      id: string,
      content: EntryContent,
      base: Entry | null = null,
      resumed?: Unsaved,
    ): Promise<Answer<{ entry: Entry }>> {
      const draft: Unsaved = { id, content, base, token: crypto.randomUUID() };
      const replaced = [current.get(id), resumed];
      const before = discards.get(id);
      kept.write(draftKey(draft), draft);
      current.set(id, draft);
      for (const old of replaced) if (old) forget(old);
      return inTurn(id, () => sendSave(draft, () => discards.get(id) !== before));
    },

    /** Deletes an entry for good, along with anything typed for it until now that was not saved. */
    remove(id: string): Promise<Answer<{ deleted: DeletedEntry }>> {
      const drafts = kept.all<Unsaved>(`${draftsOf(id)}.`);
      return inTurn(id, async () => {
        const answer = await ask<{ deleted: DeletedEntry }>("DELETE", pathOf(id), "deleted");
        if (answer.ok) {
          drafts.forEach(forget);
          kept.remove(historyKey(id));
        }
        return answer;
      });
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
    unsaved: (): Unsaved[] => kept.all<Unsaved>(`kairoscope.unsaved.${userId}.`),

    /** Forgets something unsaved, because the person said to. If it is waiting to be sent, it is not sent. */
    discard(draft: Unsaved) {
      if (current.get(draft.id)?.token === draft.token) {
        discards.set(draft.id, (discards.get(draft.id) ?? 0) + 1);
      }
      forget(draft);
    },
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
