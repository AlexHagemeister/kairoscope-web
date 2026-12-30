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
  /** The words of the title that say it. */
  when: string;
  /** What the title and the answer become when it is taken. The title is theirs, so nothing said about when later takes it away. */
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

/** Names and words as much as times: "Theresa May 2019", "a protest march 2017". A day settles it, or a pause, or a capital after a small letter: "graduated May 2012". */
const ALSO_A_WORD = new RegExp(`^(?:may|mar(?:ch)?|spring|fall)\\b(?! (?:the )?${DAY}\\b)`, "i");
const A_MONTH = /^(?:May|Mar(?:ch)?)\b/;
/** A phone makes the first letter large, so "Graduated May 2012" is told from "Theresa May 2019" by its ending. */
const HAPPENED = /^(?:[a-z]|(?:[A-Z][a-z]{2,}ed|Born|Met|Got|Left|Began|Went|Bought)$)/;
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
  // "A book about June 2009".
  if (before !== "" && /^about\b/i.test(when)) return false;
  return before === "" || /[,:;–—-]$/.test(before) || (A_MONTH.test(when) && HAPPENED.test(before)) || !(ALSO_A_WORD.test(when) || A_NAME.test(when));
}

/** What people put after a date without its being part of it: "summer 2009 🌊". */
const ORNAMENT = /[\p{Extended_Pictographic}\p{Regional_Indicator}][\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0F\s]*$/u;
const AT_THE_END = /[\s.,;!]+$/;
const IN_BRACKETS = /^(.*?)\s*[([]([^()[\]]+)[)\]][\s.,;!]*$/;

/**
 * The date a title holds, with what taking it would make of the two, or null. It is read as in the field
 * for when. When taking it would leave nothing of the title, or something cut off, the title stays whole.
 * Nothing is offered once they have said when, or have begun to. `isOld` when the title may be from an
 * earlier day, whose "yesterday" was another one.
 */
export function notice(state: Giving, title: string, context: WhenContext, isOld = false): Noticed | null {
  if (state.chosen || state.words) return null;
  // What is on their line has names too, and here a name is only a name.
  const plainly = { ...context, known: [] };
  const ornament = ORNAMENT.exec(title.replace(AT_THE_END, ""))?.[0] ?? "";
  const bare = ornament ? title.slice(0, title.lastIndexOf(ornament)).replace(AT_THE_END, "") : title;
  const [, outside, within] = IN_BRACKETS.exec(bare) ?? [];
  const text = within === undefined ? bare : outside ? `${outside}, ${within}` : within;
  const read = readWhen(text, plainly);
  if (!read.ok) return null;
  const { apart } = read;
  const from = apart?.from ?? { when: tidy(text), before: "", after: "" };
  if (!isFirm(from) || (isOld && RECENT.test(from.when))) return null;
  const said = say(state, text, plainly);
  const timing = said.apart ?? said.timing;
  const isClean = apart && tidy(apart.name) !== tidy(text) && !IS_CUT.test(apart.name) && (!outside || tidy(apart.name) === tidy(outside));
  const left = isClean ? [apart.name, ornament].filter(Boolean).join(" ") : title;
  return { timing, when: from.when, title: left, giving: takeName({ ...said, timing, apart: undefined }) };
}

/** Whether a title that was written on still has the words that say this date. */
export function holds(title: string, { when }: Noticed): boolean {
  const text = tidy(title);
  const at = text.lastIndexOf(when);
  return at >= 0 && !/[\p{L}\d]/u.test(text[at - 1] ?? "") && !/[\p{L}\d]/u.test(text[at + when.length] ?? "");
}
