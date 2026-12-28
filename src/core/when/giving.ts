// What a person has said about when, while they are still saying it. Words, steps, and the line all
// change the same thing. Pure: each function answers with the next state.
//
// A moment and a stretch are two shapes of one thing (VISION, open tensions): `timing.end` alone
// tells them apart, and nothing else here or in storage knows of a type.

import {
  countsFromBigBang, formatGiven, isSpan, sinceWords, unclippedExtent, UTC, type EntryTiming, type GivenDate,
} from "../time";
import { justNow, type WhenContext } from "./build";
import { decadeOf, inTheirWords, isPossible, readWhen, type Possible, type Unread } from "./read";
import { trail } from "./steps";

export type Side = "start" | "end";

export interface Giving {
  timing: EntryTiming;
  /** Which end of a stretch the next answer is for. A moment only has a start. */
  side: Side;
  /** Said by the person, and not only where the line happened to be. */
  chosen: boolean;
  /** What is in the field for their own words. */
  words: string;
  /** Why those words have no place yet. They are kept, and go with the next place given. */
  unread: Unread | null;
  /** The years those words leave possible: "before 1995". */
  years?: Possible;
  /** The words above still wait for a place. */
  unplaced: boolean;
  /** Where the steps stand, or null at the beginning of them. */
  at: GivenDate | null;
  /** The answer before the words in the field, so that a half-typed date never leaves anything behind. */
  before: Answer | null;
  /** What it was before it turned from a moment into a stretch or back, until something else is said. */
  turned: Giving | null;
}
type Answer = Pick<Giving, "timing" | "side" | "chosen" | "at">;
const answerOf = ({ timing, side, chosen, at }: Giving): Answer => ({ timing, side, chosen, at });

const NO_WORDS = { words: "", unread: null, years: undefined, unplaced: false, before: null, turned: null };
/** Words still waiting for a place stay in the field, whatever else is tapped. */
const waiting = ({ words, unread, years, unplaced }: Giving) => (unplaced ? { ...NO_WORDS, words, unread, years, unplaced } : NO_WORDS);

/** `chosen` when the person pointed at it or said it before. The steps then go on from there. */
export function given(timing: EntryTiming, chosen: boolean): Giving {
  const side = timing.start === "unknown" && isSpan(timing) ? "end" : "start";
  const state: Giving = { timing, side, chosen, ...NO_WORDS, at: null };
  const date = current(state);
  // From a single minute there is no going on, only back up through everything.
  return chosen && date?.from.minute === undefined ? { ...state, at: date } : state;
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
    if (placed && read.reason !== "ahead" && isPossible(placed, read.years)) return { ...state, words, unread: read.reason, timing: put(state.timing, state.side, inTheirWords(placed, words)) };
    const decade = read.years && decadeOf(read.years, context);
    const { start } = before.timing;
    // An end is only looked for after the beginning.
    const near = decade && !(before.side === "end" && typeof start === "object" && decade.to!.year < start.from.year) ? decade : null;
    return { ...state, ...before, ...(near && { at: near }), before, turned: null, words, unread: read.reason, years: read.years, unplaced: true };
  }
  const { timing } = read;
  const next: Giving = { ...state, ...before, before, turned: null, words, chosen: true, unread: null, years: undefined, unplaced: false };
  if (isSpan(timing)) {
    const side = timing.start === "unknown" ? "end" : "start";
    return { ...next, timing, side, at: current({ ...next, timing, side }) };
  }
  const date = timing.start as GivenDate;
  return { ...next, timing: put(before.timing, before.side, date), at: date };
}

/** Pointed at, or stepped to. Words that could not be read stay with it: that is what they are for. */
export function place(state: Giving, date: GivenDate): Giving {
  const { words, unread, years } = state;
  const answer: Answer = { timing: put(state.timing, state.side, date), side: state.side, at: date, chosen: true };
  // "Tomorrow" says nothing about a day that has been, nor "before 1995" about one in 2009.
  if (!unread || unread === "ahead" || !isPossible(date, years)) return { ...answer, ...NO_WORDS };
  return { ...answer, timing: put(state.timing, state.side, inTheirWords(date, words)), words, unread, years, unplaced: false, before: answer, turned: null };
}

/** One step back toward the beginning. The answer gets looser with it, until there is nothing looser. */
export function back(state: Giving, context: WhenContext): Giving {
  const before = state.at && trail(state.at, context).at(-2);
  return before ? place(state, before.date) : { ...state, at: null };
}

/** An end that has no date: still going, or nobody remembers. That settles it, so words for it have no place left. */
export function leaveOpen(state: Giving, side: Side, as: "unknown" | "ongoing"): Giving {
  const { timing } = state;
  const next: EntryTiming = side === "end" ? { ...timing, end: as } : { ...timing, start: "unknown" };
  return { timing: next, side, at: null, chosen: true, ...NO_WORDS };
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
  // While their words wait for a place, the steps may stand elsewhere than the answer.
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
  if (countsFromBigBang(from, 1)) {
    const since = sinceWords({ from, to });
    return since === said ? null : since;
  }
  const plainly = formatGiven(rest, locale);
  return plainly === said ? null : plainly;
}
