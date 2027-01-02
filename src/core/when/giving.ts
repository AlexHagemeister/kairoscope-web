// What a person has said about when, while they are still saying it. Words, the disc, and the line
// all change the same thing. Pure: each function answers with the next state.
//
// A moment and a stretch are two shapes of one thing (VISION, open tensions): `timing.end` alone
// tells them apart, and nothing else here or in storage knows of a type.

import {
  formatGiven, isNearBigBang, isSpan, precisionOf, sinceWords, unclippedExtent, UTC, type EntryTiming, type GivenDate, type Zones,
} from "../time";
import { justNow, type WhenContext } from "./build";
import { inTheirWords, isPossible, readWhen, type Happened, type Possible, type Unread } from "./read";
import { canBeAround } from "./steps";

export type Side = "start" | "end";

export interface Giving {
  timing: EntryTiming;
  /** Which end of a stretch the next answer is for. A moment only has a start. */
  side: Side;
  /** Said by the person, and not only where the line happened to be. */
  chosen: boolean;
  /**
   * What happened, when they said that too: "born", of "born March 3rd, 1984". It stays with every
   * later answer about when, until other words take its place (`told`).
   */
  name?: string;
  /** `timing` without that name. `timing` itself keeps all their words. */
  apart?: EntryTiming;
  /** The same for words that still wait for a place. */
  happened?: Happened;
  /** What is in the field for their own words. */
  words: string;
  /** Why those words have no place yet. They are kept, and go with the next place given. */
  unread: Unread | null;
  /** The years those words leave possible: "before 1995". */
  years?: Possible;
  /** The words above still wait for a place. */
  unplaced: boolean;
  /** Where the disc stands while words wait for a place, and otherwise the answer. Null when there is neither. */
  at: GivenDate | null;
  /** The answer before the words in the field, so that a half-typed date never leaves anything behind. */
  before: Answer | null;
  /** What it was before it turned from a moment into a stretch or back, until something else is said. */
  turned: Giving | null;
}
type Answer = Pick<Giving, "timing" | "side" | "chosen" | "at" | "name">;
const answerOf = ({ timing, side, chosen, at, name }: Giving): Answer => ({ timing, side, chosen, at, name });

const NO_WORDS = { apart: undefined, happened: undefined, words: "", unread: null, years: undefined, unplaced: false, before: null, turned: null };
/** Words still waiting for a place stay in the field, whatever else is tapped. */
const waiting = ({ words, unread, years, unplaced, happened }: Giving) => (unplaced ? { ...NO_WORDS, words, unread, years, unplaced, happened } : NO_WORDS);

/** `chosen` when the person pointed at it or said it before. The disc then stands there. */
export function given(timing: EntryTiming, chosen: boolean): Giving {
  const side = timing.start === "unknown" && isSpan(timing) ? "end" : "start";
  const state: Giving = { timing, side, chosen, ...NO_WORDS, at: null };
  const date = current(state);
  // From a single minute there is no going on, only back up through everything.
  return chosen && date?.from.minute === undefined ? { ...state, at: date } : state;
}

/**
 * What this says of a thing that has this title so far, and the state to go on from. Without one, what
 * happened is its title, and the date keeps only what is left of their words. A title they gave is
 * theirs: then the date keeps all of them, so that nothing they said is lost, and nothing is there twice.
 */
export function told(state: Giving, title: string): { title: string; giving: Giving } {
  if (title.trim() || !state.name) return { title, giving: state };
  return { title: state.name, giving: state.apart ? { ...state, timing: state.apart, apart: undefined } : state };
}

/**
 * They wrote in the title, and from then on it is theirs, whatever it says and also when it is empty,
 * until they say something else about when. The date stays as it stands (`told`), and the field is
 * free, but for words that still wait for a place.
 */
export function takeName(state: Giving): Giving {
  return { ...state, ...waiting(state), name: undefined };
}

/** The date on the side being answered, when there is one. */
export function current({ timing, side }: Giving): GivenDate | null {
  const date = side === "start" ? timing.start : timing.end;
  return typeof date === "object" ? date : null;
}

function put(timing: EntryTiming, side: Side, date: GivenDate): EntryTiming {
  if (!isSpan(timing)) return { start: date, end: null };
  return side === "start" ? { ...timing, start: date } : { ...timing, end: date };
}

/**
 * Typed in their own words. Every letter comes through here, and each time the whole field is read
 * again on top of the answer from before the typing: "2003-07-14" is a stretch on its way to a day.
 */
export function say(state: Giving, words: string, context: WhenContext): Giving {
  const before = state.before ?? answerOf(state);
  if (!words.trim()) return { ...state, ...before, ...NO_WORDS, words };
  const read = readWhen(words, context);
  if (!read.ok) {
    // They have shown where these words go, and are only changing how they put it.
    const placed = state.unread && !state.unplaced ? current(state) : null;
    if (placed && read.reason !== "ahead" && isPossible(placed, read.years)) return { ...state, ...named(state, placed, words, read.happened, before.name), words, unread: read.reason };
    const { start } = before.timing;
    // An end is only looked for after the beginning.
    const near = read.near && !(before.side === "end" && typeof start === "object" && (read.near.to ?? read.near.from).year < start.from.year) ? read.near : null;
    // What an end is called says nothing about the whole.
    const happened = before.side === "end" ? undefined : read.happened;
    return { ...state, ...before, ...(near && { at: near }), before, apart: undefined, happened, turned: null, words, unread: read.reason, years: read.years, unplaced: true };
  }
  const { timing, apart } = read;
  const next: Giving = { ...state, ...before, before, apart: undefined, happened: undefined, turned: null, words, chosen: true, unread: null, years: undefined, unplaced: false };
  if (isSpan(timing)) {
    const side = timing.start === "unknown" ? "end" : "start";
    return { ...next, timing, side, ...apart && { name: apart.name, apart: apart.timing }, at: current({ ...next, timing: apart?.timing ?? timing, side }) };
  }
  const date = timing.start as GivenDate;
  if (!apart || before.side === "end") return { ...next, timing: put(before.timing, before.side, date), at: date };
  const plainly = apart.timing.start as GivenDate;
  return { ...next, timing: put(before.timing, before.side, date), name: apart.name, apart: put(before.timing, before.side, plainly), at: plainly };
}

/**
 * They go back to the field, and what they write there now is said on top of the answer as it stands.
 * Words that could not be read are gone on with, also those of something that is on the line already.
 */
export function goOn(state: Giving, context: WhenContext): Giving {
  if (state.unread) return state;
  const clean: Giving = { ...state, ...NO_WORDS };
  const date = current(clean);
  if (date?.said === undefined) return clean;
  const read = readWhen(date.said, context);
  if (read.ok) return clean;
  // Taken away, they leave the date they were given.
  const plainly = { ...date };
  delete plainly.said;
  return { ...clean, words: date.said, unread: read.reason, years: read.years, before: { ...answerOf(clean), timing: put(state.timing, state.side, plainly), at: plainly } };
}

/** Words that could not be read, on the date they were given: as when it was, or as what happened then. */
function named({ timing, side }: Giving, date: GivenDate, words: string, happened: Happened | undefined, name: string | undefined): Pick<Giving, "timing" | "name" | "apart" | "happened"> {
  const all = put(timing, side, inTheirWords(date, words));
  if (!happened) return { timing: all, name, apart: undefined, happened };
  const plainly = { ...date };
  delete plainly.said;
  return { timing: all, name: happened.name, apart: put(timing, side, happened.said ? inTheirWords(plainly, happened.said) : plainly), happened };
}

/** Given a date some other way than in words. Words that could not be read stay with it: that is what they are for. */
export function place(state: Giving, date: GivenDate): Giving {
  const { words, unread, years } = state;
  const name = state.unplaced ? state.before?.name ?? state.name : state.name;
  const answer: Answer = { timing: put(state.timing, state.side, date), side: state.side, at: date, chosen: true, name };
  // "Tomorrow" says nothing about a day that has been, but "dentist" of "dentist tomorrow" does. Nor does "before 1995" about one in 2009.
  if (unread === "ahead" && state.happened) return { ...answer, ...NO_WORDS, name: state.happened.name };
  if (!unread || unread === "ahead" || !isPossible(date, years)) return { ...answer, ...NO_WORDS };
  return { ...answer, ...named(state, date, words, state.happened, state.before?.name), words, unread, years, unplaced: false, before: { ...answer, name: state.before?.name }, turned: null };
}

/** Whose clock a time is on, where that is not the one here. */
function clockElsewhere(date: GivenDate, zones: Zones): Pick<GivenDate["from"], "tz" | "offsetMin"> | null {
  const { hour, tz, offsetMin } = date.from;
  if (hour === undefined) return null;
  const { from } = unclippedExtent(date, zones);
  const theirs = offsetMin !== undefined ? offsetMin * 60 : tz === undefined ? undefined : zones.named(tz)?.offsetAt(from);
  if (theirs === undefined || Math.round((theirs - zones.viewer.offsetAt(from)) / 60) === 0) return null;
  return { ...(tz !== undefined && { tz }), ...(offsetMin !== undefined && { offsetMin }) };
}

/**
 * What a finger on the disc said. "Around" stays with a time that is as exact as before. A clock time of elsewhere, such as of a photo
 * from a trip, stays on that clock on another day too, since that is the clock it was read from.
 */
export function turnedTo(state: Giving, turned: GivenDate, { zones }: WhenContext): Giving {
  const before = state.unplaced ? null : current(state);
  const clock = before && turned.from.hour !== undefined && !turned.to ? clockElsewhere(before, zones) : null;
  const date = clock ? { ...turned, from: { ...turned.from, ...clock } } : turned;
  const isAlike = before?.about && !before.to && canBeAround(date) && precisionOf(before.from) === precisionOf(date.from);
  return place(state, isAlike ? { ...date, about: true } : date);
}

/**
 * Their words for the end being said that are more than a date. Without a date they have no place left there.
 * Once they have one, the date keeps what is not in the title (`told`).
 */
export function wordsFor(state: Giving, context: WhenContext): string {
  const { unread, words, unplaced } = goOn(state, context);
  return !unread ? "" : unplaced ? words.trim() : (current(state)?.said ?? "");
}

/** An end that has no date: still going, or nobody remembers. That settles it, so words for it have no place left. */
export function leaveOpen(state: Giving, side: Side, as: "unknown" | "ongoing"): Giving {
  const { timing } = state;
  const next: EntryTiming = side === "end" ? { ...timing, end: as } : { ...timing, start: "unknown" };
  return { timing: next, side, at: null, chosen: true, name: state.name, ...NO_WORDS };
}

/** Nobody says when any more, so it is just now. What happened stays, and words that never had a place of their own wait for one again. */
export function unsaid(state: Giving, context: WhenContext): Giving {
  const name = state.unplaced ? state.before?.name ?? state.name : state.name;
  const next: Giving = { timing: { start: justNow(context), end: null }, side: "start", chosen: false, name, ...NO_WORDS, at: null };
  return state.unread ? say(next, state.words, context) : next;
}

/** The last of it was let go of on the disc: an end of a stretch then has no date, and a moment is just now. */
export function saidNothing(state: Giving, context: WhenContext): Giving {
  return isSpan(state.timing) ? leaveOpen(state, state.side, "unknown") : unsaid(state, context);
}

export function turnTo(state: Giving, side: Side): Giving {
  if (state.side === side) return state;
  const next = { ...state, side, ...waiting(state) };
  return { ...next, at: current(next) };
}

/** From a moment to a stretch, and back. What was said stays as loose as it was, and turning back at once undoes it. */
export function reshape(state: Giving, stretch: boolean, context: WhenContext): Giving {
  const { timing, chosen } = state;
  if (stretch === isSpan(timing)) return state;
  if (state.turned) return state.turned;
  const clean = { ...state, ...waiting(state), turned: state };
  if (stretch) {
    const { start } = timing;
    // Nobody said when yet, so neither end is known.
    if (!chosen || start === "unknown") return { ...clean, timing: { start: "unknown", end: "unknown" }, side: "start", at: null, chosen: true };
    // "The 90s", as a stretch, began in the 90s. Nobody said 1990, or 1999.
    return { ...clean, timing: { start, end: "unknown" }, side: "end", at: null };
  }
  const known = [timing.start, timing.end].find((date) => date !== null && typeof date === "object");
  const date = known ?? justNow(context);
  return { ...clean, timing: { start: date, end: null }, side: "start", at: known ?? null, chosen: known !== undefined };
}

export function toggleAround(state: Giving): Giving {
  // While their words wait for a place, the disc may stand elsewhere than the answer.
  const date = state.unplaced ? (state.at ?? current(state)) : current(state);
  if (!date) return state;
  const next = { ...date, about: !date.about };
  if (state.unplaced) return place(state, next);
  return { ...state, timing: put(state.timing, state.side, next), at: next, chosen: true, ...NO_WORDS };
}

/** What a date in the person's own words was taken to cover, or null when the words say it already. */
export function covers(date: GivenDate, locale: string): string | null {
  if (date.said === undefined) return null;
  const { said, ...rest } = date;
  const { from, to } = unclippedExtent(rest, { viewer: UTC, named: () => undefined });
  // As the ruler counts there. A calendar would say the year 13,787,000,000 BC.
  const since = sinceWords({ from, to });
  if (since === said) return null;
  if (isNearBigBang(from)) return since;
  const plainly = formatGiven(rest, locale);
  return plainly === said ? null : plainly;
}
