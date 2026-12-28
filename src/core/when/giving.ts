// What a person has said about when, while they are still saying it. Words, steps, and the line all
// change the same thing. Pure: each function answers with the next state.
//
// A moment and a stretch are two shapes of one thing (VISION, open tensions): `timing.end` alone
// tells them apart, and nothing else here or in storage knows of a type.

import { formatGiven, isSpan, type EntryTiming, type GivenDate } from "../time";
import { justNow, plain, type WhenContext } from "./build";
import { inTheirWords, readWhen } from "./read";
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
  unread: "unclear" | "birth" | null;
  /** The words above still wait for a place. */
  unplaced: boolean;
  /** Where the steps stand, or null at the beginning of them. */
  at: GivenDate | null;
}

/** `chosen` when the person pointed at it or said it before. The steps then go on from there. */
export function given(timing: EntryTiming, chosen: boolean): Giving {
  const side = timing.start === "unknown" && isSpan(timing) ? "end" : "start";
  const state: Giving = { timing, side, chosen, words: "", unread: null, unplaced: false, at: null };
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

/** Typed in their own words. Every letter comes through here, so half a word changes nothing. */
export function say(state: Giving, words: string, context: WhenContext): Giving {
  if (!words.trim()) return { ...state, words, unread: null, unplaced: false };
  const read = readWhen(words, context);
  if (!read.ok) return { ...state, words, unread: read.reason, unplaced: true };
  const { timing } = read;
  const next = { ...state, words, chosen: true, unread: null, unplaced: false };
  if (isSpan(timing)) {
    const side = timing.start === "unknown" ? "end" : "start";
    return { ...next, timing, side, at: current({ ...next, timing, side }) };
  }
  const date = timing.start as GivenDate;
  return { ...next, timing: put(state.timing, state.side, date), at: date };
}

/** Pointed at, or stepped to. Words that could not be read stay with it: that is what they are for. */
export function place(state: Giving, date: GivenDate): Giving {
  const { words, unread } = state;
  const kept = unread ? inTheirWords(date, words) : date;
  return { ...state, timing: put(state.timing, state.side, kept), at: date, chosen: true, words: unread ? words : "", unplaced: false };
}

/** One step back toward the beginning. The answer gets looser with it, until there is nothing looser. */
export function back(state: Giving, context: WhenContext): Giving {
  const before = state.at && trail(state.at, context).at(-2);
  return before ? place(state, before.date) : { ...state, at: null };
}

/** An end that has no date: still going, or nobody remembers. */
export function leaveOpen(state: Giving, side: Side, as: "unknown" | "ongoing"): Giving {
  const { timing } = state;
  const next: EntryTiming = side === "end" ? { ...timing, end: as } : { ...timing, start: "unknown" };
  return { ...state, timing: next, side, at: null, chosen: true, words: "", unread: null, unplaced: false };
}

export function turnTo(state: Giving, side: Side): Giving {
  if (state.side === side) return state;
  const next = { ...state, side, words: "", unread: null, unplaced: false };
  return { ...next, at: current(next) };
}

/** From a moment to a stretch, and back. What was said stays, as far as it fits. */
export function reshape(state: Giving, stretch: boolean, context: WhenContext): Giving {
  const { timing, chosen } = state;
  if (stretch === isSpan(timing)) return state;
  const clean = { ...state, words: "", unread: null, unplaced: false };
  if (stretch) {
    const { start } = timing;
    // Nobody said when yet, so neither end is known.
    if (!chosen || start === "unknown") return { ...clean, timing: { start: "unknown", end: "unknown" }, side: "start", at: null, chosen: true };
    // "The 90s", as a stretch, is from 1990 to 1999.
    if (start.to) return { ...clean, timing: { start: { ...plain(start.from), about: start.about }, end: { ...plain(start.to), about: start.about } }, side: "end", at: start.to ? plain(start.to) : null };
    return { ...clean, timing: { start, end: "unknown" }, side: "end", at: null };
  }
  const known = [timing.start, timing.end].find((date) => date !== null && typeof date === "object");
  const date = known ?? justNow(context);
  return { ...clean, timing: { start: date, end: null }, side: "start", at: known ?? null, chosen: known !== undefined };
}

export function toggleAround(state: Giving): Giving {
  const date = current(state);
  if (!date) return state;
  const next = { ...date, about: !date.about };
  return { ...state, timing: put(state.timing, state.side, next), at: next, chosen: true };
}

/** What a date in the person's own words was taken to cover, or null when the words say it already. */
export function covers(date: GivenDate, locale: string): string | null {
  if (date.said === undefined) return null;
  const { said, ...rest } = date;
  const plainly = formatGiven(rest, locale);
  return plainly === said ? null : plainly;
}
