// Notices a date in a title, so that it can be offered. Nobody asked for a date there, so this is much
// stricter than what reads the field for when (read.ts): a date that is missed costs a tap, and a silly
// offer is in the way. "Blade Runner 2049", "Summer of 69" and "Theresa May 2019" are names.

import type { EntryTiming } from "../time";
import type { WhenContext } from "./build";
import { say, takeName, type Giving } from "./giving";
import { CLOCK, COUNT, HOLIDAY, inside, MONTH, PART, readWhen, SEASON, tidy, WEEKDAY } from "./read";

export interface Noticed {
  /** What to offer: the date as it would be stored. */
  timing: EntryTiming;
  /** What the title and the answer become when it is taken. As from the field for when, an empty title means that `giving` has it (`told`). */
  title: string;
  giving: Giving;
}

const YEAR = "\\d{4}";
const DAY = "\\d{1,2}(?:st|nd|rd|th)?";
/** Dates that say their year. A bare "2009" is not one of them, and neither is "summer of 69". */
const DATED = [
  `(?:(?:early|mid|late|the (?:beginning|start|middle|end) of)[ -])?${MONTH},? (?:of )?(?:${YEAR}|'\\d{2})`,
  `(?:${WEEKDAY},? )?(?:the )?(?:${MONTH} (?:the )?${DAY}|${DAY} (?:of )?${MONTH}),? (?:${YEAR}|'\\d{2})(?:,? (?:at )?${CLOCK}|,? in the ${PART})?`,
  `(?:the )?${SEASON} (?:of |in )?${YEAR}`,
  `(?:${HOLIDAY}),? (?:of |in )?${YEAR}`,
  `\\d{1,2}/\\d{1,2}/(?:${YEAR}|\\d{2})`, `\\d{1,2}\\.\\d{1,2}\\.${YEAR}`, `${YEAR}-\\d{2}-\\d{2}`,
].join("|");
/** A year alone needs a word that makes it one. */
const A_YEAR = `(?:(?:back )?in|since|around|(?:in )?(?:early|mid|late)|(?:at |around )?the (?:beginning|start|middle|end) of)[ -](?:about |around )?${YEAR}`;
/** Not "in the 90s", which can be the weather. */
const A_DECADE = "(?:in|during) the (?:(?:early|mid|late)[ -])?(?:'\\d0|\\d{2}[1-9]0)'?s";
/** Either side can leave its year to the other: "June to August 2009". */
const A_STRETCH = `(?:from )?(?:${DATED}|${YEAR}|${MONTH}(?: ${DAY})?)(?: ?[-–—] ?| to | until | till | through )(?:${DATED}|${YEAR}|${DAY},? ${YEAR})`;
const FIRM = new RegExp(`^(?:${inside(`(?:(?:in|on|during|since|around|about) (?:about |around )?)?(?:${DATED})|${A_YEAR}|${A_DECADE}|${A_STRETCH}`)})$`, "i");
/** Counted from now, and only at the end of what happened. As written there: "Yesterday" with a capital is a song. */
const RECENT = new RegExp(`^(?:${inside(`(?:the day before )?yesterday(?: ${PART})?|last (?:night|week|weekend|month|year|(?:${WEEKDAY}))|this ${PART}|${COUNT} (?:minute|hour|day|week|month|year)s? ago`)})$`, "i");
/** After these the time belongs to what they say: "just like last year", "same time last week". */
const HOLDS_ON = /^(?:like|unlike|same|time|was|is|were|not|every|any|one|called|named|titled|song|film|movie)$/i;

/** Names and words as much as times: "Theresa May 2019", "a protest march 2017". A day settles it, or a pause. */
const ALSO_A_WORD = new RegExp(`^(?:may|mar(?:ch)?|spring|fall)\\b(?! (?:the )?${DAY}\\b)`, "i");
/** "Donna Summer 1979". Nobody else writes it so in the middle of a line. */
const A_NAME = /^(?:Spring|Summer|Autumn|Fall|Winter)\b/;
/** A number of something, and no year: "one in 2000", "in 1500 words". */
const A_NUMBER = /^(?:\d+|one)$/i;
const COUNTED = /^(?:words|steps|people|miles|metres|meters|feet|pieces|parts|dollars|euros|pounds|calories|days|years|km|m|ft)\b/i;
/** What is left would read as cut off: "moved to Denver back", "at grandma's". */
const IS_CUT = /\b(?:back|right|all|way)$|^(?:at|in|on|with|for|from|to|by|near|of|and|or|but)\b/i;

function isFirm({ when, before, after }: { when: string; before: string; after: string }): boolean {
  if (RECENT.test(when)) return before !== "" && after === "" && /^[a-z\d]/.test(when) && !HOLDS_ON.test(before);
  if (!FIRM.test(when)) return false;
  if (/^(?:in|around) \d{4}$/i.test(when) && (A_NUMBER.test(before) || COUNTED.test(after))) return false;
  return before === "" || /[,:;–—-]$/.test(before) || !(ALSO_A_WORD.test(when) || A_NAME.test(when));
}

/**
 * The date a title holds, with what taking it would make of the two, or null. It is taken as if it had
 * been said in the field for when. When that would leave nothing of the title, or something cut off, the
 * title stays whole. Nothing is offered once they have said when, or have begun to.
 */
export function notice(state: Giving, title: string, context: WhenContext): Noticed | null {
  if (state.chosen || state.words) return null;
  // What is on their line has names too, and here a name is only a name.
  const plainly = { ...context, known: [] };
  const read = readWhen(title, plainly);
  if (!read.ok) return null;
  const { apart } = read;
  if (!isFirm(apart?.from ?? { when: tidy(title), before: "", after: "" })) return null;
  const giving = say(state, title, plainly);
  const timing = giving.apart ?? giving.timing;
  if (apart && tidy(apart.name) !== tidy(title) && !IS_CUT.test(apart.name)) return { timing, title: "", giving };
  return { timing, title, giving: takeName({ ...giving, timing, apart: undefined }) };
}
