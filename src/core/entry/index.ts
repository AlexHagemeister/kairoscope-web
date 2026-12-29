/**
 * An entry: something a person placed on the line. The rules for saving one, shared by the server
 * and every app. src/app/api/v1/API.md describes how one travels.
 *
 * A stored entry is never put through these rules to be read back, so making one stricter cannot
 * hide what somebody already has.
 */
import { isStorableText, isVisibleText } from "../text";
import {
  checkNewEntry, parseTiming,
  type EntryTiming, type Moment, type NewEntryProblem, type Parsed, type TimingProblem, type Zones,
} from "../time";

/** What a person gives. */
export interface EntryContent {
  /** What it is, in a few words. Empty when they gave none. */
  name: string;
  /** When. Event or span follows from it, and is not stored. */
  timing: EntryTiming;
  /** Anything longer. Absent when there is nothing. */
  words?: string;
}

export interface Entry extends EntryContent {
  /** A UUID, made on the device and written in lowercase. */
  id: string;
  /** Goes up every time the entry changes. A save names the version it was made from. */
  version: number;
  /** When the server saved the last change, by the server's clock: an ISO 8601 string. */
  changedAt: string;
}

/** All that is left of a deleted entry, so that other devices learn it is gone. */
export interface DeletedEntry {
  id: string;
  deletedAt: string;
}

/** Lengths count UTF-16 units, which is `.length` here and `.utf16.count` in Swift. */
export const MAX_NAME_LENGTH = 200;
export const MAX_WORDS_LENGTH = 50_000;

/** Why an entry cannot be saved, and what to tell the person. Codes are part of the API. */
export const ENTRY_PROBLEMS = {
  invalid_request: "That did not work.",
  name_missing: "There is nothing here yet.",
  name_too_long: "That name is too long.",
  words_too_long: "That is more than one entry can hold.",
  text_unreadable: "Some of those characters cannot be saved.",
  date_missing: "Say when it started or when it ended.",
  date_invalid: "That date does not work.",
  date_in_future: "That has not happened yet.",
  ends_before_start: "That ends before it starts.",
} as const;
export type EntryProblem = keyof typeof ENTRY_PROBLEMS;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The ID in lowercase, or null if it is not a UUID. Swift writes them in uppercase. */
export function parseEntryId(input: string): string | null {
  const id = input.toLowerCase();
  return UUID.test(id) ? id : null;
}

export interface SaveCheck {
  zones: Zones;
  now: Moment;
  /** SERVER_SLACK_SECONDS on the server. None on a device, which knows its own zone. */
  slackSeconds?: number;
}

/**
 * An entry that says nothing. All there is of it is its photos: it does not show before one is
 * there, and it goes with the last one.
 */
export const isBare = ({ name, words }: Pick<EntryContent, "name" | "words">) => !name && !words;

/** More than a line ever shows. */
const LINE_LETTERS = 80;
/** What stands for an entry on the line: its name, or how its words begin. Only shown, never stored. Empty for a bare one, which its picture stands for. */
export function lineName({ name, words }: Pick<EntryContent, "name" | "words">): string {
  if (name || !words) return name;
  const text = words.slice(0, 40 * LINE_LETTERS).trim().replace(/\s+/g, " ");
  // Letters as a person sees them: an emoji made of several parts stays whole.
  const letters = Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
  return letters.length <= LINE_LETTERS ? text : `${letters.slice(0, LINE_LETTERS).join("").trimEnd()}…`;
}
/** The same where its picture does not show, as in a lane, a list, or for a voice: "a photo", "3 photos". */
export const spokenName = (entry: Pick<EntryContent, "name" | "words">, photos = 1) =>
  lineName(entry) || (photos === 1 ? "a photo" : `${photos} photos`);

/**
 * Checks the name and the words. What has nothing to see in it counts as not given. Both may be
 * empty, for an entry that is only photos: whether there are any is for the caller to know.
 */
export function parseText(name: unknown, words: unknown): Parsed<{ name: string; words?: string }, EntryProblem> {
  if (name === undefined || name === null) return { ok: false, problem: "name_missing" };
  if (typeof name !== "string") return { ok: false, problem: "invalid_request" };
  if (words !== undefined && words !== null && typeof words !== "string") {
    return { ok: false, problem: "invalid_request" };
  }
  if (!isStorableText(name) || (words && !isStorableText(words))) return { ok: false, problem: "text_unreadable" };
  const given = isVisibleText(name) ? name : "";
  if (given.length > MAX_NAME_LENGTH) return { ok: false, problem: "name_too_long" };
  if (!words || !isVisibleText(words)) return { ok: true, value: { name: given } };
  if (words.length > MAX_WORDS_LENGTH) return { ok: false, problem: "words_too_long" };
  return { ok: true, value: { name: given, words } };
}

/**
 * Checks when. A timing equal to the `stored` one always passes: someone fixing a typo in a name
 * is not asked to answer for a date that was fine when they gave it.
 */
export function parseWhen(timing: unknown, check: SaveCheck, stored?: EntryTiming): Parsed<EntryTiming, EntryProblem> {
  if (stored !== undefined && sameJson(timing, stored)) return { ok: true, value: stored };
  if (timing === undefined || timing === null) return { ok: false, problem: "date_missing" };
  const parsed = parseTiming(timing);
  if (!parsed.ok) return { ok: false, problem: timingProblem(parsed.problem) };
  const problem = checkNewEntry(parsed.value, check.zones, check.now, check.slackSeconds);
  return problem ? { ok: false, problem: NEW_ENTRY_PROBLEMS[problem] } : parsed;
}

const NEW_ENTRY_PROBLEMS: Record<NewEntryProblem, EntryProblem> = {
  "start-in-future": "date_in_future",
  "end-in-future": "date_in_future",
  "ends-before-start": "ends_before_start",
};

function timingProblem(problem: TimingProblem): EntryProblem {
  if (problem === "no-known-end") return "date_missing";
  const reason = typeof problem === "string" ? problem : problem.problem;
  if (reason === "shape" || reason === "unknown-field") return "invalid_request";
  return reason === "backwards" ? "ends_before_start" : "date_invalid";
}

/** Whether two entries say the same thing. */
export const sameContent = (a: EntryContent, b: EntryContent) =>
  a.name === b.name && a.words === b.words && sameJson(a.timing, b.timing);

export const sameTiming = (a: EntryTiming, b: EntryTiming) => sameJson(a, b);

/** Enough to recognize our own lost saves, without filling a device's storage. */
const MOST_SENT = 5;
/**
 * What a device remembers sending for one draft, with what it sends now as the last. The answer to a
 * save can get lost after the save has landed, and then this tells it from someone else's change.
 */
export const withSent = (sent: readonly EntryContent[], now: EntryContent): EntryContent[] =>
  [...sent.filter((other) => !sameContent(other, now)), now].slice(-MOST_SENT);
/**
 * The server has something newer than the draft was made from. Whether that is this device's own
 * lost save: then nobody else changed the entry, and the draft can be saved on top of it.
 */
export const isOwnSave = (theirs: EntryContent, sent: readonly EntryContent[]) => sent.some((ours) => sameContent(ours, theirs));

/** Whether two values are the same JSON. The order of keys means nothing: the database changes it. */
function sameJson(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const given = (value: object) => Object.entries(value).filter(([, inner]) => inner !== undefined);
  const right = new Map(given(b));
  const left = given(a);
  return left.length === right.size && left.every(([key, value]) => right.has(key) && sameJson(value, right.get(key)));
}

export { learn, NOTHING_KNOWN, without, type Known } from "./known";
