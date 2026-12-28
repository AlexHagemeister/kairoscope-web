// What someone was adding before it was known who they are, and who that most likely is.
//
// Two people can share a phone, and one's words are never shown to the other. So what is typed early
// has an owner as soon as the phone can name one: the person who was signed in here last, and has not
// signed out. It is then kept with everything else of theirs (entries-client.ts). When the phone
// cannot name anyone, it is a note. A note goes by itself only to whoever signs in straight from it.
// Anyone else is asked whether it is theirs, without being shown a word of it.

import type { EntryTiming } from "@/core/time";
import { createKeeper, type PhoneStorage } from "../entries-client";

/** What someone was adding, in the words of the screen it was on. */
export interface Typed {
  timing: EntryTiming;
  /** They said when themselves. */
  chosen?: boolean;
  name?: string;
  words?: string;
  /** What they typed for when, while it has no place on the line yet. */
  when?: string;
  /** How many photos they had chosen. The photos themselves do not outlive the page. */
  photos?: number;
}

/** What someone was about to do when they went to sign in. It stays in this tab, and not for long. */
export interface Intent {
  timing: EntryTiming;
  /** They said when themselves. */
  chosen?: boolean;
  /** The time is only where they were, and "now" is whenever they come back. */
  now?: boolean;
  /** Kept on the phone already, under this name (entries-client.ts). */
  draft?: string;
  /** Kept on the phone as a note, under this ID. */
  note?: string;
}

export interface Note {
  id: string;
  typed: Typed;
  /** Who said that it is not theirs. */
  notOf: string[];
}

const INTENT = "kairoscope.adding";
const NOTE = "kairoscope.typed-early.";
const LIKELY = "kairoscope.last-person";
/** How long someone can take to sign in and still come back to what they were doing. */
const INTENT_MS = 15 * 60_000;

/** Storage as it is when it is used, since a browser can refuse even to name it. */
const lazily = (which: () => Storage): PhoneStorage => ({
  getItem: (key) => which().getItem(key),
  setItem: (key, value) => which().setItem(key, value),
  removeItem: (key) => which().removeItem(key),
  key: (i) => which().key(i),
  get length() {
    return which().length;
  },
});
const phone = createKeeper(lazily(() => localStorage));
const tab = createKeeper(lazily(() => sessionStorage));

// --- who it most likely is ---

/** The person who was signed in here last, while nothing says that they no longer are. */
export const likelyPerson = () => phone.read<{ id: string }>(LIKELY)?.id ?? null;
export function rememberPerson(id: string | null) {
  if (id === null) phone.remove(LIKELY);
  else if (id !== likelyPerson()) phone.write(LIKELY, { id });
}

// --- notes ---

/** Keeps a note, or what it has become. False when the phone would not store it: it is then gone with the page. */
export function keepNote(id: string, typed: Typed): boolean {
  return phone.write(NOTE + id, { id, typed, notOf: [] } satisfies Note);
}
export const forgetNote = (id: string) => phone.remove(NOTE + id);
/** What nobody has claimed, without what this person said is not theirs. */
export const notesFor = (userId: string | null) => phone.all<Note>(NOTE).filter(({ notOf }) => !userId || !notOf.includes(userId));
export const notMine = (note: Note, userId: string) => phone.write(NOTE + note.id, { ...note, notOf: [...note.notOf, userId] });

// --- on the way to sign in ---

/** They are leaving to sign in, and this is what to come back to. */
export const rememberIntent = (intent: Intent) => tab.write(INTENT, { ...intent, at: Date.now() });
export const forgetIntent = () => tab.remove(INTENT);

/** What they were about to do, once. A note it names is theirs now, and no longer a note: keep what it says. */
export function takeIntent(): (Intent & { typed?: Typed }) | null {
  const found = tab.read<Intent & { at: number }>(INTENT);
  forgetIntent();
  // Too late to tell who is back. What they typed is still kept as a draft or a note.
  if (!found || !(Date.now() - found.at < INTENT_MS)) return null;
  const intent: Intent = { ...found };
  delete (intent as Partial<typeof found>).at;
  if (!intent.note) return intent;
  const note = notesFor(null).find(({ id }) => id === intent.note);
  if (!note) return null;
  forgetNote(note.id);
  return { ...intent, typed: note.typed };
}
/** They came back without signing in, so whoever signs in next may be someone else. A time alone is nobody's words. */
export function leaveIntent() {
  if (tab.read<Intent>(INTENT)?.note) forgetIntent();
}
