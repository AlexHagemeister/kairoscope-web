// How screens read and save entries. It speaks the API in api/v1/API.md and
// keeps what the person typed until the server has it.

import {
  ENTRY_PROBLEMS, isBare, isOwnSave, parseText, parseWhen, withSent,
  type DeletedEntry, type Entry, type EntryContent, type EntryProblem,
} from "@/core/entry";
import { fromUnixMs, type EntryTiming } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";
import { createAsk, refusal, type Answer, type Failure, type Send } from "./api-client";

/** A failed save comes with the kept draft, to pass to `retry` or `discard`. */
export type SaveAnswer = { ok: true; entry: Entry } | (Failure & { unsaved: Unsaved });

/** Something the person typed that the server does not have yet. An entry can have several. */
export interface Unsaved {
  id: string;
  content: EntryContent;
  /** The entry it is an edit of, or null for a new one. */
  base: Entry | null;
  /**
   * What was sent for this draft and got no answer. It may have landed all the same, and this tells
   * the person's own save from someone else's. What the server refused is not in it.
   */
  sent: EntryContent[];
  /** Names the draft. It stays the same through retries. */
  draft: string;
  /** Names this one try. */
  attempt: string;
  /** What they typed for when, while it has no place on the line yet. */
  when?: string;
  /** How many photos they had chosen for it. The photos themselves do not outlive the page. */
  photos?: number;
  /** What those are known by when they are picked again (`markOf`), as far as they could be read. */
  marks?: string[];
  /** Whether they said when themselves. Drafts from before this was kept do not say, and then they did. */
  chosen?: boolean;
}

export interface Changes {
  entries: Entry[];
  deleted: DeletedEntry[];
  /** Pass it to the next `changes` to hear only what is new. */
  next: string;
}

export type PhoneStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export interface EntriesClientOptions {
  /** Whose entries: `user.id` from /api/auth/get-session. Make a new client when that changes. */
  userId: string;
  storage?: PhoneStorage;
  fetch?: Send;
}

/** With these, a save may have landed all the same. Any other failure is a refusal. */
const NO_ANSWER = ["unreachable", "unavailable"];

/** One for the page, so that what storage refuses is not lost between two clients of the same person. */
let phone: ReturnType<typeof createKeeper> | undefined;

export type EntriesClient = ReturnType<typeof createEntriesClient>;

export function createEntriesClient({
  userId,
  storage,
  fetch: send,
}: EntriesClientOptions) {
  const ask = createAsk(userId, send);
  const kept = storage ? createKeeper(storage) : (phone ??= createKeeper(window.localStorage));
  // Filed by person, so what one typed is never offered to the next one to use this phone.
  const mine = `kairoscope.unsaved.${userId}.`;
  const keyOf = ({ id, draft }: Unsaved) => `${mine}${id}.${draft}`;
  const keep = (unsaved: Unsaved) => kept.write(keyOf(unsaved), unsaved);
  /** False once the person has discarded it, or typed something newer in its place. */
  const isKept = (unsaved: Unsaved) => kept.read<Unsaved>(keyOf(unsaved))?.attempt === unsaved.attempt;
  function forget(unsaved: Unsaved) {
    if (isKept(unsaved)) kept.remove(keyOf(unsaved));
  }

  const pathOf = (id: string) => `/api/v1/entries/${id}`;

  async function trySave(unsaved: Unsaved): Promise<SaveAnswer> {
    // Kept before anything can go wrong.
    keep(unsaved);
    const { id, content, base } = unsaved;

    // The same rules as the server's, but in the person's own zone.
    const text = parseText(content.name, content.words);
    if (!text.ok) return { ...refused(text.problem), unsaved };
    // Photos that stand by themselves go through `placeBare`. The server knows whether an older entry has any.
    if (!base && isBare(text.value)) return { ...refused("name_missing"), unsaved };
    const when = parseWhen(content.timing, { zones: intlZones, now: fromUnixMs(Date.now()) }, base?.timing);
    if (!when.ok) return { ...refused(when.problem), unsaved };
    const clean: EntryContent = { ...text.value, timing: when.value };

    const sent = withSent(unsaved.sent, clean);
    let trying: Unsaved = { ...unsaved, sent };
    const put = () => {
      keep(trying);
      return ask<{ entry: Entry }>("PUT", pathOf(id), "entry", { ...clean, version: trying.base?.version ?? null });
    };
    let answer = await put();
    if (!answer.ok && answer.error === "changed_elsewhere" && answer.entry) {
      const { entry } = answer;
      if (isKept(trying) && isOwnSave(entry, sent)) {
        // An earlier try of this draft did land. Nobody else changed it, so save on top of that.
        trying = { ...trying, base: entry };
        answer = await put();
      }
    }
    if (!answer.ok) {
      if (!NO_ANSWER.includes(answer.error)) {
        const wasKept = isKept(trying);
        // What is deleted stays so, whatever was sent.
        trying = { ...trying, sent: answer.error === "deleted" ? [] : unsaved.sent };
        if (wasKept) keep(trying);
      }
      return { ...answer, unsaved: trying };
    }
    forget(trying);
    return answer;
  }

  return {
    /**
     * Keeps what the person is typing, without sending it, so that closing the page loses nothing.
     * Pass what this returned the last time to keep on with the same draft. Save it with `retry`.
     */
    keep(typed: Pick<Unsaved, "id" | "content" | "base" | "when" | "photos" | "marks" | "chosen">, before?: Unsaved): Unsaved {
      const unsaved = { sent: [], draft: crypto.randomUUID(), attempt: crypto.randomUUID(), ...before, ...typed };
      keep(unsaved);
      return unsaved;
    },

    /** Whether a draft would still be here after the page is closed. False when the phone's storage refused it. */
    lasts: (unsaved: Unsaved) => kept.lasts(keyOf(unsaved)),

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

    /**
     * Makes the entry that a photo by itself stands on. Nobody typed anything, so nothing is kept here:
     * whoever holds the photo asks again, with the same ID. One that is there already is fine, whatever it says by now.
     * With its `version` it gets this date instead of its own, unless it has changed since.
     */
    async placeBare(id: string, timing: EntryTiming, version: number | null = null): Promise<Answer<{ entry: Entry }>> {
      const answer = await ask<{ entry: Entry }>("PUT", pathOf(id), "entry", { name: "", timing, version });
      return !answer.ok && answer.error === "changed_elsewhere" && answer.entry ? { ok: true, entry: answer.entry } : answer;
    },

    /** Deletes an entry for good, along with anything typed for it until now that was not saved. */
    async remove(id: string): Promise<Answer<{ deleted: DeletedEntry }>> {
      const drafts = kept.all<Unsaved>(`${mine}${id}.`);
      const answer = await ask<{ deleted: DeletedEntry }>("DELETE", pathOf(id), "deleted");
      if (answer.ok) drafts.forEach(forget);
      return answer;
    },

    /**
     * Deletes an entry that has no name, no words, and no photo, and only then. The server looks at that
     * itself, so nothing written elsewhere can go with it. What was typed for it here stays too.
     */
    removeIfEmpty: (id: string) => ask<{ deleted: DeletedEntry | null; entry?: Entry }>("DELETE", `${pathOf(id)}/if-empty`, "deleted"),

    /** Whether something typed for it is not saved yet. */
    hasUnsaved: (id: string) => kept.all<Unsaved>(`${mine}${id}.`).length > 0,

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

const refused = (problem: EntryProblem) => refusal(problem, ENTRY_PROBLEMS[problem]);

/** JSON in the phone's storage. What storage will not take, such as when it is full, is held in memory. */
export function createKeeper(storage: PhoneStorage) {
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
    /** Whether what is under this key outlives the page. */
    lasts: (key: string) => !memory.has(key),
    /** False when storage refused it. */
    write(key: string, value: object): boolean {
      const text = JSON.stringify(value);
      try {
        storage.setItem(key, text);
        memory.delete(key);
        return true;
      } catch {
        memory.set(key, text);
        return false;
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
