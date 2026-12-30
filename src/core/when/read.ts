// Reads when something was from how a person says it: "around 2009", "yesterday evening", "2003 to
// 2007", "summer when I was eight". English only. What it cannot read it says so, and never guesses.
//
// Words that carry something the plain date would lose ("early 90s", "in college") are kept with the
// date, as `said`. Words that only make sense today ("yesterday", "last summer") are not: read next
// year, they would be wrong.

import { isStorableText, isVisibleText } from "../text";
import { add, formatGiven, MAX_SAID_LENGTH, type EntryTiming, type GivenDate, type PartialDate } from "../time";
import {
  clock, dayOf, daysFromCivil, hoursOf, inYears, isAhead, isRealDay, justNow, monthsBack, partOf, plain, range, seasonOf, today,
  PARTS, type Part, type Season, type WhenContext,
} from "./build";
import { readDeep } from "./deep";

/**
 * `unclear` means the words are fine and only their place on the line is missing. `birth` is the
 * same, where knowing when the person was born would have done. `ahead` is a day still to come, and
 * the line holds only what has happened.
 */
export type Unread = "unclear" | "birth" | "ahead";
/** What happened, told in the same breath as when: "born March 3rd, 1984" is "born", and that day. */
export interface Apart {
  name: string;
  /** When, without the name. The reading's own `timing` keeps all the words, for a thing that is called something else. */
  timing: EntryTiming;
  /** The words that said when, and the ones right before and after them. */
  from: { when: string; before: string; after: string };
}
/** The same for words with no place yet: what they would call it, and what is left that says when. */
export interface Happened {
  name: string;
  said?: string;
}
/** `years` when the words say on which side of a year it was. `near` is where to start looking, when they name a year or a decade. */
export type Reading =
  | { ok: true; timing: EntryTiming; apart?: Apart }
  | { ok: false; reason: Unread; years?: Possible; near?: GivenDate; happened?: Happened };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const NUMBERS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
  "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty",
];
const TENS = ["twenties", "thirties", "forties", "fifties", "sixties", "seventies", "eighties", "nineties"];
const FEW: Record<string, number> = { a: 1, an: 1, "a couple": 2, "a couple of": 2, "a few": 3, "several": 5 };
const HOLIDAYS: Record<string, [number, number]> = {
  "christmas eve": [12, 24], "christmas day": [12, 25], christmas: [12, 25], "new year's eve": [12, 31], "new year's day": [1, 1],
  "new year's": [1, 1], halloween: [10, 31], "valentine's day": [2, 14], "fourth of july": [7, 4], "4th of july": [7, 4],
};

export const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
export const SEASON = "(spring|summer|autumn|fall|winter)";
export const WEEKDAY = `(${WEEKDAYS.map((day) => `${day.slice(0, 3)}(?:${day.slice(3)})?`).join("|")})`;
export const PART = "(morning|afternoon|evening|night)";
const PART_OF_A_MONTH = `(?:the )?(?:early|mid|middle|late|beginning|start|end)(?: of |[- ])${MONTH}`;
/** "98" is a year. "12" could be a day or an hour, so from 0 to 31 it takes an apostrophe. */
const BARE_YEAR = "3[2-9]|[4-9]\\d";
const YEAR = `(\\d{4}|['’]\\d{2}|ad 0*[1-9]\\d{0,2}|${BARE_YEAR})`;
const DECADE = `(?:'?(\\d0)'?s|(\\d{2}[1-9]0)'?s|(${TENS.join("|")}))`;
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
export const CLOCK = "(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)?";
export const COUNT = `(\\d{1,3}|${Object.keys(FEW).sort((a, b) => b.length - a.length).join("|")}|${NUMBERS.slice(1).join("|")})`;

export const HOLIDAY = Object.keys(HOLIDAYS).join("|");
/** Without its groups, for use where they would be counted. */
export const inside = (pattern: string) => pattern.replace(/\((?!\?)/g, "(?:");
/** Words that say no more about when, wherever they stand after a doubt. After any other it may go on to say something: "not sure, early June", "not sure when, it lasted a year". */
const IDLE = "(?:exactly|the|it|that|this|i|we|when|if|what|which|how|long|for|or|and|sure|any|more|anymore|though|precise|exact|actual|day|date|month|year|hour|time|was|were|is|did|had|have|been|may|might|end|ended|ends|stopped|finished|over|start|started|began|happened)\\b";
/** "When we got married": what they do not know is told in any words, but for those that name a time or a length. */
const CLAUSE = `(?!'?\\d|(?:for (?!how)|before|after|but|or|next|previous|early|mid|late|last|lasted|first|second|third|(?:end|start|beginning|middle|half|rest) of|an? (?:hour|day|week|month|year|decade)|${inside(PART)}|${WEEKDAYS.join("|")}|${inside(MONTH)}|${inside(SEASON)}|${HOLIDAY}|${TENS.join("|")}|${NUMBERS.slice(2).join("|")})\\b)[\\w']+`;
const FORGOTTEN = `(?:(?:i |we )?(?:don'?t|do not|can'?t|cannot|can not) (?:remember|know|recall|say)|not sure|no idea)(?:(?: exactly)? (?:when|what|which|how)(?: ${CLAUSE}){0,12})?(?:,? ${IDLE}){0,8}|unknown|who knows|\\?+`;
/** What they do not remember is a side of it, and not the date itself. */
const ABOUT_AN_END = /\b(?:end(?:ed|s)?|finish(?:ed)?|stop(?:ped)?|over|how long|until|start(?:ed)?|began|begin(?:ning)?)\b/i;
const ONGOING = "(?:it'?s |i'?m |and |and it'?s |and i'?m )*(?:still (?:going|on|here|there|ongoing|today|now)|still|ongoing|now|today|the present|present)(?: on)?";

const match = (text: string, pattern: string) => new RegExp(`^(?:${pattern})$`, "i").exec(text);
const monthNumber = (word: string) => MONTHS.findIndex((name) => name.startsWith(word.toLowerCase().slice(0, 3))) + 1;
const weekdayNumber = (word: string) => WEEKDAYS.findIndex((day) => day.startsWith(word.toLowerCase().slice(0, 3)));
const monthWords = (year: number, month: number) => `${MONTHS[month - 1][0].toUpperCase()}${MONTHS[month - 1].slice(1)} ${year}`;
/** 1970 began on a Thursday. */
const weekdayOf = (days: number) => (((days + 4) % 7) + 7) % 7;
const seasonName = (word: string) => (word.toLowerCase() === "fall" ? "autumn" : word.toLowerCase()) as Season;

function countOf(word: string): number {
  const lower = word.toLowerCase();
  return FEW[lower] ?? (NUMBERS.includes(lower) ? NUMBERS.indexOf(lower) : Number(lower));
}

/** One date as read, and whether its words are worth keeping. */
interface Read {
  date: GivenDate;
  keep?: boolean;
}

export function readWhen(input: string, context: WhenContext): Reading {
  const text = tidy(input);
  if (!text || !isVisibleText(text)) return { ok: false, reason: "unclear" };
  const whole = readDeep(text, today(context).year) ?? readWinter(text) ?? readFirstTen(text);
  if (whole) return isAhead(whole, context) ? { ok: false, reason: "ahead" } : { ok: true, timing: { start: whole, end: null } };
  const spans = readSpan(text, context);
  if (spans) {
    const begins = spans.start;
    return typeof begins === "object" && isAhead(begins, context) ? { ok: false, reason: "ahead" } : { ok: true, timing: spans };
  }
  const date = readDate(text, context, true);
  if (date === "birth") return { ok: false, reason: "birth" };
  if (match(text, AHEAD) || (date && isAhead(date, context))) return { ok: false, reason: "ahead" };
  if (date) return { ok: true, timing: { start: date, end: null } };
  const named = readNamed(input, context);
  if (named) return named;
  const years = beside(text, context);
  const near = years ? decadeOf(years, context) : nearIn(text, context);
  // "We lived by the lake" may be all there is to say of it. "When we lived by the lake" only says when, like "before 1995".
  const saysOnlyWhen = /^(?:in|at|on|during|when|while|before|after|until|since|back|sometime|around|about)\b/i.test(text) && !new RegExp(`^(?:in|on) (?:${MONTH}|${SEASON}|${WEEKDAY})(?!\\w)`, "i").test(text);
  const happened = !years && !saysOnlyWhen && tellsWhat(text) && { name: trimEnd(wordsOf(input)) };
  return { ok: false, reason: "unclear", ...(years && { years }), ...(near && { near }), ...(happened && { happened }) };
}

/** The one year that is named, or else the one decade, in words with no date in them. Only a place to start looking. */
function nearIn(text: string, context: WhenContext): GivenDate | null {
  const now = today(context).year;
  const years = [...new Set([...text.matchAll(/(?<![\w,.'])(?:\d{4}|'\d{2})\b/g)].map(([year]) => yearOf(year, now)))];
  if (years.length > 0) {
    if (years.some((year) => year > now || year < now - LIFE_YEARS)) return null;
    // "Until early July 2009" is looked for in 2009, and so is "2009, don't know if it was June".
    const about = text.replace(/\b(?:until|till|between)\b/gi, "").replace(/(\d\b.*)\b(?:not sure|(?:don'?t|do not|can'?t|cannot|can not) (?:know|remember|recall|say))\b/i, "$1");
    if (years.length === 1 && !NOT_THEN.test(about)) return plain({ year: years[0] });
    const [first, last] = [Math.min(...years), Math.max(...years)].map((year) => Math.floor(year / 10));
    return first === last ? decadeOf({ from: years[0] }, context) : null;
  }
  // "In my late twenties" counts from a birth.
  const decade = new RegExp(`(?<!\\b(?:my|our|your|his|her|their) (?:(?:early|mid|middle|late)[ -])?)(?<![\\w'])${DECADE}\\b`, "i").exec(text);
  const { from, to } = (decade && readYears(decade[0], context)?.date) ?? {};
  return from && from.year <= now ? inYears(from.year, to!.year - from.year + 1, `the ${from.year}s`) : null;
}

/** Only the bare words: "the next summer after college" was long ago. */
const AHEAD = `(?:sometime |some time |maybe |probably |early |late )*(?:the )?(?:(?:day after )?tomorrow(?: ${PART})?|next (?:week|weekend|month|year|decade|${MONTH}|${SEASON}|${WEEKDAYS.join("|")}|${HOLIDAY})|in (?:the future|${COUNT} (?:minute|hour|day|week|month|year|decade)s?(?:'? time)?)|later(?: today| tonight)?|soon|some ?day)`;

/** Doubt right before the year is about the year, and so is doubt before all of it. */
const DOUBTS = /^(?:maybe|perhaps|probably|possibly|i think|i guess|(?:it )?(?:might|could|may|must) (?:be|have been))\b/i;
/** Right beside the year, these put it on one side of it, or leave it open. */
const BESIDE = "before|after|since|until|till?|by|prior|than|from|to|through|thru|past|beyond|over|under|almost|nearly|towards?|pre|post|or|and|between";
/** What can stand between one of those and the year: "to the end of", "or maybe early". */
const ON_THE_WAY = "the|in|on|of|at|about|around|sometime|some time|maybe|probably|perhaps|early|mid|middle|late|start|beginning|end|first|second|third|last|week|weekend|half|part";
const LEANS = new RegExp(`(?:^|\\b)(?:(?!(?:over|under)\\b)(?:${BESIDE}|into|starting|as of|beginning(?! of))(?:,? (?:${ON_THE_WAY}))*|${BESIDE})$`, "i");
/** "Mid to late June" is all in June. */
const PART_TO_PART = /\b(?:from )?(?:the )?(?:early|mid|middle|late|beginning|start) (?:to|or|and) (?:the )?(?=(?:early|mid|middle|late|end)(?: of)?$)/i;
const LEANS_ON = new RegExp(`^(?:(?:${BESIDE}|bce?|ad|ce|onwards?)\\b|(?:on|forward)$)`, "i");
/** Anywhere, these say it was not then, or count from it, or that nobody knows. */
const NOT_THEN = /n't\b|\b(?:not?|never|cannot|except|unknown|forg[eo]t|remember|recall|know|before|after|since|until|till|prior|earlier|later|than|ago|next|following|previous|between)\b/i;
/** A number further back than this was hardly a year anyone means by "the trip": "flight 1549". */
const LIFE_YEARS = 120;

// --- what happened and when, in one breath ---

const FULL_YEAR = "(?<![\\w,.'-])(?:\\d{4}|'\\d{2})(?!\\w|,\\d)";
const DAY_AND_MONTH = `\\b(?:${MONTH} (?:the )?${DAY}|${DAY} (?:of )?${MONTH})\\b`;
const YEARED = `${FULL_YEAR}|\\b\\d{1,2}[/.]\\d{1,2}[/.](?:\\d{4}|\\d{2})\\b|\\b\\d{1,2}/\\d{4}\\b|\\b\\d{4}-\\d{1,2}(?:-\\d{1,2})?\\b|\\b(?:${MONTH}|${SEASON}) ${YEAR}(?!\\w)|(?<![\\w'])${DECADE}(?!\\w)`;
/** Counted from now, so the words would be wrong by next year. */
const RECENT = `\\b(?:just now|today|tonight|yesterday|last night|${COUNT} (?:minute|hour|day|week|month|year|decade)s? (?:ago|back)|(?:this|last) (?:week|weekend|month|year|${PART}|${SEASON}|${MONTH}|${HOLIDAY}|${WEEKDAY}))(?!\\w)`;
const oneOf = (...patterns: string[]) => new RegExp(inside(patterns.join("|")), "i");
/**
 * What marks a few words as when. "61" is no year beside "Highway", and "may" is no month in "as soon as I
 * may". "In January" and "on Friday" are the last ones that have been, as they are when said alone.
 */
const SAYS_WHEN = oneOf(YEARED, RECENT, DAY_AND_MONTH, `^(?:in|during) ${MONTH}$`, `^on ${WEEKDAY}(?!\\w)`, `^(?:${WEEKDAYS.join("|")}) ${PART}$`, `^(?:on|at) (?:${HOLIDAY})$`,
  "^at \\d{1,2}(?::\\d{2})? ?[ap]\\.?m\\.?$", "^at (?:noon|midday|midnight)$", `^when i was (?:about |around )?(?:\\d{1,3}|${NUMBERS.join("|")})(?: years old)?$`);
const MOVED_IN = oneOf(`^(?:in|on) (?:${RECENT})`);
const HAS_A_YEAR = oneOf(YEARED);
const IS_RECENT = oneOf(RECENT);
/** These may begin a name as well: "Friday market", "March 5 miles". A year settles it, or a pause. */
const MAY_BE_A_NAME = oneOf(`^(?:${MONTH}|${SEASON}|${WEEKDAY}|${HOLIDAY})(?: (?:the )?${DAY})?$`);
/** In a name these say a time of their own, and nobody can tell which was meant. */
const ANOTHER_WHEN = oneOf("\\d{4}", "'\\d{2}\\b", "\\d'?s\\b", "\\d[:/]\\d", "\\d ?[ap]\\.?m\\b", `\\b(?:${TENS.join("|")})\\b`, DAY_AND_MONTH, RECENT,
  "\\b(?:tomorrow|noon|midday|midnight)\\b", `^(?:in the |at )?${PART}$`, "^(?:and |it'?s |i'?m )*still\\b");
/** Beside a day this is the time. "Got married at 31 in 2015" is not. */
const AT_AN_HOUR = oneOf(`\\bat (?:about |around )?(?:\\d|(?:${NUMBERS.join("|")})\\b)`);
const ONLY_AN_HOUR = /^at (?:\d{1,2}(?::\d{2})? ?[ap]\.?m\.?|noon|midday|midnight)$/i;
/** Beside only a time of day, these say which day it was: "christmas dinner at 7pm". */
const NAMES_A_DAY = oneOf(`\\b(?:(?:${WEEKDAYS.join("|")})s?|${MONTH}|${SEASON}|${HOLIDAY})(?!\\w)`);
const DOUBTED = /n't\b|\b(?:or|not|unknown|forg[eo]t|remember|recall|know|idea)\b|\?/i;
/** "Summers in the 90s" were many times, and no one stretch of ten years. */
const MANY_TIMES = /^(?:(?:our|my|the|his|her|their|those|all|many) )*\S*[^s\s]s$/i;
/** A name does not end in these: the words after them were taken away, or they are about when themselves. "Moved in" and "it was over" are whole. */
const GOES_ON = new RegExp(`(?:^|\\s)(?:the|an?|of|at|to|for|with|from|than|as|and|or|about|around|sometime|some time|maybe|probably|perhaps|exactly|just|only|early|mid|middle|late|start|beginning|end|week|my|our|your|his|their)$`, "i");
/** Words that tell of nothing that happened. "It may well have been" is no name, and neither is "the first week of". */
const TELLS_NOTHING = oneOf(`^(?:[\\d'.:/-]+(?:s|st|nd|rd|th|am|pm)?|${MONTH}|${SEASON}s?|${WEEKDAY}|${PART}s?|${TENS.join("|")}|${NUMBERS.join("|")}|${ON_THE_WAY}|${BESIDE}|${IDLE}|`
  + "a|an|as|so|by|with|then|than|now|still|ago|back|once|again|just|well|very|quite|really|about|roughly|possibly|think|guess|believe|probable|"
  + "i|i'm|we|you|he|she|they|it's|there|here|my|our|your|his|her|their|its|those|these|some|am|are|be|being|do|does|has|might|could|must|would|should|can|"
  + "cannot|\\w+n't|not|no|never|idea|know|remember|recall|say|said|um+|uh+|h+m+|oh|ok|okay|yeah|like|pretty|lol|all|most|unknown|who|why|while|during|next|previous|following|later|earlier|times?|"
  + "minutes?|hours?|days?|weeks?|weekends?|fortnight|months?|years?|decades?|century|centuries|age|aged|old|couple|few|several|long|short|other|both|today|tonight|yesterday|tomorrow|noon|midday|midnight|onwards?|ongoing|going)$");
const tellsWhat = (words: string) =>
  tidy(words).split(/[\s,;:()&+–—]+/).some((word) => /[\p{L}\p{S}]/u.test(word) && !TELLS_NOTHING.test(word.replace(/^[^\p{L}\p{N}\p{S}']+|[^\p{L}\p{N}\p{S}]+$/gu, "")));

const wordsOf = (input: string) => input.replace(/\s+/g, " ").trim().split(" ");
/** Their words up to where the date began, or to the end, without the mark that stood there. "D.C." keeps its own. */
const trimEnd = (words: string[]) => words.join(" ").replace(/[\s,;:–—-]+$/, "").replace(/(?<!\.\S*)\.$/, "");

const PART_HYPHEN = new RegExp(`\\b(early|mid|late)-(?=${inside(`(?:${MONTH}|${SEASON}) (?:of )?(?:\\d{4}|['’]\\d{2})`)}\\b)`, "gi");
/** The longest way anyone says when is shorter than this many words. */
const MOST_WORDS = 14;

/**
 * "Born March 3rd, 1984", "March 2015 moved to Oakland", "college 2008 to 2012": what happened is
 * theirs to say, and the rest is when. The date comes last, or first, or before a place: "married on
 * June 5, 2010 in Rome". In doubt nothing is split, since a wrong date is worse than none.
 *
 * "Spring break 2008" is both. The year is when, and "spring break" is what it is called: so the line
 * can call it that, and "2008" under it says the rest once.
 */
function readNamed(input: string, context: WhenContext): Reading | null {
  if (tidy(input).length > MAX_SAID_LENGTH) return null;
  // "Late-summer 2009" says the season as well as "late summer 2009" does.
  const words = wordsOf(input.replace(PART_HYPHEN, "$1 "));
  const count = words.length;
  // "2008 June" says it the other way round.
  const turned = match(tidy(input), `(${FULL_YEAR}),? (.+)`);
  const date = turned && readDate(`${turned[2]} ${turned[1]}`, context);
  if (date && date !== "birth" && !NOT_THEN.test(turned[2]) && !LEANS_ON.test(turned[2])) return isAhead(date, context) ? { ok: false, reason: "ahead" } : { ok: true, timing: { start: date, end: null } };
  // The first that is a date decides, the longest first: "around 2009" before "2009".
  for (let at = Math.max(1, count - MOST_WORDS); at < count; at++) {
    const found = readApart(words, at, count, tidy(input), context);
    if (found !== undefined) return found;
  }
  for (let to = Math.min(count - 1, MOST_WORDS); to > 0; to--) {
    const found = readApart(words, 0, to, tidy(input), context);
    if (found !== undefined) return found;
  }
  for (let to = 2; to < count; to++) {
    if (!/^(?:in|at|with|near)$/i.test(words[to])) continue;
    for (let at = Math.max(1, to - MOST_WORDS); at < to; at++) {
      const found = readApart(words, at, to, tidy(input), context);
      if (found !== undefined) return found;
    }
  }
  return null;
}

/** Takes the words from `at` to `to` for when, and the rest for what happened. Undefined when those are no date, and null when it is not clear what the two say together. */
function readApart(words: string[], at: number, to: number, text: string, context: WhenContext): Reading | null | undefined {
  const when = tidy(words.slice(at, to).join(" ")).replace(/[\s:–—-]+$/, "");
  const before = tidy(words.slice(0, at).join(" "));
  const after = tidy(words.slice(to).join(" "));
  if (!after && !NOT_THEN.test(before) && !ANOTHER_WHEN.test(before) && match(when, `tomorrow(?: ${PART})?|next (?:week|weekend|month|year)`)) return { ok: false, reason: "ahead", ...(tellsWhat(before) && { happened: { name: trimEnd(words.slice(0, at)) } }) };
  if (!SAYS_WHEN.test(when)) return undefined;
  const isRecent = IS_RECENT.test(when);
  const hasYear = HAS_A_YEAR.test(when);
  // "Moved in yesterday" is "moved in".
  if (before && (MOVED_IN.test(when) || /^(?:in|on) (?:in|on) /i.test(when))) return undefined;
  if (!before && MAY_BE_A_NAME.test(when) && !/[,:]$/.test(words[to - 1])) return undefined;
  // "Fall semester started August 2009": that is what happened, and no stretch.
  if (/^(?:it )?(?:began|started|ended|finished|stopped)\b/i.test(when)) return undefined;
  // "A bad fall in 2009" was no season, "women's march 2017" no month, and "a dog called June 2015" is a dog.
  if (before && new RegExp(`^${SEASON} in `, "i").test(when)) return undefined;
  if ((/'s$/i.test(before) && /^march\b/i.test(when)) || (/\b(?:called|named)$/i.test(before) && match(when, `(?:${MONTH}|${SEASON}),? ${YEAR}`))) return undefined;
  // "Moved back in 2010" was moving back.
  if (before && /^back in\b/i.test(when)) return undefined;
  // "Read 2009 in bed".
  if (before && after && match(when, FULL_YEAR)) return undefined;

  const span = readSpan(when, context);
  // What comes after may say how it ended: "from June 2009 into fall".
  if (after && (/\bstill$/i.test(when) || (span && [span.start, span.end].includes("unknown")))) return null;
  const doubt = !span && DOUBTS.exec(before)?.[0];
  const part = /^(?:(?:in|on|the) )*(?:early|mid|middle|late|beginning|start|end)\b(?: of)?/i.exec(when)?.[0] ?? "";
  const lead = `${before} ${part}`.trim().replace(PART_TO_PART, "");
  // "Early to mid 2009" is more of the year than its middle.
  const isWider = part !== "" && PART_TO_PART.test(`${before} ${part}`);
  const plainly = isWider ? when.slice(part.length).trim() : when;
  const date = span ? null : readDate(doubt ? `maybe ${plainly}` : plainly, context);
  if (date === "birth") {
    // "When I was 8 months pregnant" is no age.
    if (new RegExp(`^(?:${Object.keys(UNIT_DAYS).join("|")})s?\\b`, "i").test(after)) return null;
    const what = [trimEnd(words.slice(0, at)), trimEnd(words.slice(to))].filter(Boolean).join(" ");
    return { ok: false, reason: "birth", ...(tellsWhat(what) && { happened: { name: what, said: when } }) };
  }
  const { start, end } = span ?? { start: date, end: null };
  if (!start) return undefined;
  const known = [start, end].filter((one) => one !== null && typeof one === "object");
  const [first, last] = [known[0], known.at(-1)!];
  if (known.some((one) => one.from.year < today(context).year - LIFE_YEARS)) return null;

  if ([before, after].some((name) => NOT_THEN.test(name) || ANOTHER_WHEN.test(name)) || DOUBTED.test(when)) return null;
  if (first.from.day !== undefined && [before, after].some((name) => AT_AN_HOUR.test(name))) return null;
  // Without a year said, "in June the year we got married" was not the last June.
  if (!hasYear && !isRecent && [before, after].some((name) => /\b(?:year|summer|winter)\b/i.test(name) || (ONLY_AN_HOUR.test(when) && NAMES_A_DAY.test(name)))) return null;
  // "Home for christmas 2019", "away over the summer of 2019": the date is also a part of what happened.
  const isForIt = /\b(?:for|over)$/i.test(before) && match(when, `(?:the )?(?:${MONTH}|${SEASON}|${HOLIDAY}),? (?:of |in )?${YEAR}`) !== null;
  // "Mid to late June" is all in June, and "to the end of June" is not.
  if ((LEANS.test(lead) && !isForIt) || LEANS_ON.test(after)) return null;
  // A number beside the date could belong to either: "apollo 11 july 1969".
  if ((/\d$/.test(words[at - 1] ?? "") && !/^(?:in|on|at|around|about|from|since|until)\b/i.test(when)) || /^\d/.test(after) || (before && !context.dayFirst && /^\d{1,2} (?:of )?[a-z]/i.test(when) && !/[,:]$/.test(words[at - 1]) && !isRecent)) return null;
  // "My late twenties" count from a birth.
  if (/\b(?:my|our|your|his|her|their)$/i.test(before) && oneOf(DECADE).test(when)) return null;
  if (MANY_TIMES.test(before) && last.to && last.to.year - last.from.year > 1 && !span) return null;
  // "Born in March" was hardly this year.
  if (/\b(?:born|birth)\b/i.test(before + after) && !hasYear && !isRecent) return null;
  // "On Monday March 4 2025" was a Tuesday, so one of the two is wrong. "The sun" is no Sunday.
  const weekday = new RegExp(`(?:(?:^|\\b(?:on|last) )${WEEKDAY}|\\b(${WEEKDAYS.join("|")}))$`, "i").exec(before);
  if (weekday && first.from.day !== undefined
    && (first.to || weekdayOf(daysFromCivil(first.from.year, first.from.month!, first.from.day)) !== weekdayNumber(weekday[1] ?? weekday[2]))) return null;
  const whole = { ...first, from: first.from, to: last.to ?? last.from };
  if (span ? outlasts(`${before} ${after}`, whole) : saysMore(lead.replace(DOUBTS, ""), first, context) || saysMore(after, first, context)) return null;

  // "Trip in mid to late June": those words are about when, and go with the date.
  let until = at;
  if ((!isRecent || part) && !/^(?:in|on|at|from|since|until|during|about|around|when)\b/i.test(when)) {
    // "Moved in at the end of 2009" keeps its "in".
    while (until > 0 && match(words[until - 1], `${ON_THE_WAY}|a|to|and|or|over`) && !(/^(?:in|on)$/i.test(words[until - 1]) && /^(?:in|on|at)$/i.test(words[until]))) until--;
  }
  const between = words.slice(until, at).join(" ").replace(/^(?:(?:in|on|at|of|a|about|over|sometime) ?)+/i, "");
  // A stretch has no place for more words about one of its ends: "trip, the first week of June to July 2009".
  if (span && (between.replace(/^the$/i, "") || ANOTHER_TIME.test(before))) return null;
  // Without a year their words cannot be kept with the date, so nothing can stand beside them.
  if (!hasYear && (between.replace(/^the$/i, "") || ANOTHER_TIME.test(before) || ANOTHER_TIME.test(after))) return null;
  const from = doubt && tidy(before.slice(0, doubt.length)) === doubt ? doubt.split(" ").length : 0;
  const lines = [trimEnd(words.slice(from, until)), trimEnd(words.slice(to)).replace(/^[\s,;:–—-]+/, "")];
  const parts = lines.filter(Boolean).join(" ");
  // "It may well have been June 2009" only says when. "Early last week" says more than can be kept.
  if (!tellsWhat(parts)) return span || (!hasYear && parts) ? null : { ok: true, timing: { start: hasYear ? { ...first, said: text } : first, end: null } };
  if (GOES_ON.test(lines[0]) && !isForIt) return null;
  // "2015 was a hard year", "the wedding was in 2015", and "the crash of 2008" say nothing in pieces, so all of it is the name.
  const isWhole = isForIt || /^of$/i.test(words.slice(until, at).join(" ")) || /(?:^|\s)(?:was|were|is)$/i.test(lines[0]) || (!lines[0] && /^(?:was|were|is)\b/i.test(lines[1]));
  const name = isWhole ? trimEnd(words) : parts;
  if (isAhead(first, context)) return { ok: false, reason: "ahead", happened: { name } };

  const all = (one: GivenDate, isAll: boolean) => inTheirWords(one, isAll && hasYear ? text : `${parts} ${formatGiven(one, context.locale)}`);
  return {
    ok: true,
    timing: span ? (start === first ? { start: all(first, false), end } : { start, end: all(last, false) }) : { start: all(first, true), end: null },
    apart: { name, timing: { start: between.replace(/^the$/i, "") ? inTheirWords(first, `${between} ${when}`) : start, end }, from: { when, before: words[at - 1] ?? "", after: words[to] ?? "" } },
  };
}

/** Whether what is beside a date names another time as well: "early June, early" before July 2009, "for two years" after 2003. */
function saysMore(words: string, { from, to = from }: GivenDate, context: WhenContext): boolean {
  if (outlasts(words, { from, to })) return true;
  if (from.day !== undefined && (/\b(?:week(?:end)?|fortnight|month) of(?: the)?$/i.test(words) || (words.match(DAYS_NAMED) ?? []).length > 1)) return true;
  const other = ANOTHER_TIME.exec(words)?.[1];
  if (!other) return false;
  // "In June, two years ago": the month is not in the date.
  if (from.month === undefined) return true;
  const monthOf = ({ year, month }: PartialDate) => year * 12 + month!;
  // The winter of a December is the next year's.
  return ![from.year, from.year + 1].some((year) => {
    const named = readCalendar(`${other} ${year}`, context)?.date;
    return named && monthOf(named.from) <= monthOf(to) && monthOf(named.to ?? named.from) >= monthOf(from);
  });
}

/** A month or a season with nothing but joining words between it and the date. "April and Tom's wedding" and "fall semester" are names. */
const ANOTHER_TIME = new RegExp(`\\b(${HOLIDAY}|${inside(MONTH)}|${inside(SEASON)})(?:[\\s,/&+–-]+(?:${ON_THE_WAY}|${BESIDE}|into|then|plus|up|(?:four|fif|six|seven|eigh|nin|ten|eleven|twelf|[a-z]+teen|twentie|thirtie)th|twenty|thirty)\\b)*[\\s,/&+–-]*$`, "i");
const DAYS_NAMED = new RegExp(`\\b(?:${WEEKDAYS.join("|")})\\b`, "gi");
const UNIT_DAYS: Record<string, number> = { day: 1, night: 1, weekend: 2, week: 7, fortnight: 14, month: 31, year: 366, decade: 3653 };
const LASTING = new RegExp(`(\\b(?:for|lasting) (?:about |around )?)?\\b${COUNT}[ -](${Object.keys(UNIT_DAYS).join("|")})s?\\b(?![ -](?:(?:\\w+ ){0,2}(?:reunion|anniversary)|old|birthday|sober|notice)\\b)( and a half)?`, "gi");
const AGES = /\bfor (?!the (?:first|second|last|only) time\b).*\b(?:years|decades?|century|ages|my life|while|(?:some|long) time|summers|winters|semesters|seasons)\b/i;

/** Whether words say it went on for longer than the date they stand beside. */
function outlasts(words: string, { from, to = from }: Pick<GivenDate, "from" | "to">): boolean {
  if (AGES.test(words)) return true;
  const last = to.month === undefined ? 365 : 28;
  const room = from.day !== undefined ? 1 : (to.year * 12 + (to.month ?? 1) - from.year * 12 - (from.month ?? 1)) * 30 + last;
  return [...words.matchAll(LASTING)].some(([, going, count, unit, half]) => {
    // "A year abroad 2009" is that year, and "2009 for a year" goes on into the next.
    const isThatOne = !going && !half && countOf(count) === 1 && room > 1;
    return (countOf(count) + (half ? 0.5 : 0)) * UNIT_DAYS[unit.toLowerCase()] > room + (isThatOne ? 3 : 0);
  });
}

/** The years that words like "before 1995" leave possible. They are no date, and nobody said how long before. */
export interface Possible {
  from?: number;
  to?: number;
}
export function isPossible({ from, to }: GivenDate, years: Possible | undefined): boolean {
  return !years || (from.year <= (years.to ?? Infinity) && (to ?? from).year >= (years.from ?? -Infinity));
}

function beside(text: string, context: WhenContext): Possible | undefined {
  const m = match(text, `(?:it was |sometime |some time |just |well |long |shortly |right )*(?:(before|prior to|earlier than|by|pre-?)|after|later than|post-?) ?(${MONTH} |${SEASON} (?:of )?)?${YEAR}`);
  if (!m) return undefined;
  const year = yearOf(m[5], today(context).year);
  // "Before June 1995" and "by 1995" can still be in 1995.
  const other = m[2] || /^by$/i.test(m[1] ?? "") ? 0 : 1;
  return m[1] ? { to: year - other } : { from: year + other };
}

/** The decade to start looking in. */
export function decadeOf({ from, to }: Possible, context: WhenContext): GivenDate | null {
  const first = Math.floor(Math.min(today(context).year, to ?? from!) / 10) * 10;
  return first > 0 ? inYears(first, 10, `the ${first}s`) : null;
}

/** The words themselves as `said`, on a date the person then pointed at. */
export function inTheirWords(date: GivenDate, words: string): GivenDate {
  const said = words.trim();
  return said && isVisibleText(said) && isStorableText(said) && said.length <= MAX_SAID_LENGTH ? { ...date, said } : date;
}

export const tidy = (input: string) =>
  input.replace(/[‘’]/g, "'").replace(/[“”"]/g, "").replace(/\s+/g, " ").trim().replace(/[.,;!]+$/, "");

// --- a beginning and an end ---

function readSpan(text: string, context: WhenContext): EntryTiming | null {
  const one = (words: string) => {
    const date = readDate(words, context);
    return date === "birth" ? null : date;
  };
  let m: RegExpExecArray | null;

  // Sometime between two dates is one loose date.
  if ((m = match(text, "(?:sometime |some time |somewhere )?between (.+?) and (.+)"))) {
    // One loose date has no place for the words of each side.
    if (new RegExp(PART_OF_A_MONTH, "i").test(text)) return null;
    const between = pair(m[1], m[2], one, context);
    return between && { start: joined(between[0], between[1]), end: null };
  }
  // The end, and no beginning.
  if ((m = match(text, `(?:${FORGOTTEN})(?:,| -)? (?:to|until|till|ended|but it ended)(?: in| on)? (.+)`)) ||
    (m = match(text, "(?:it )?(?:ended|finished|stopped|until|till|up to|up until)(?: in| on| at)? (.+?)")) ) {
    const end = one(m[1].replace(new RegExp(`,? (?:but )?(?:${FORGOTTEN}|start unknown|beginning unknown)$`, "i"), ""));
    if (end) return { start: "unknown", end };
  }
  // The beginning, and still going.
  // "9am today" is a time, so "today" and "now" need a word that leads up to them. "Still" does not.
  const leads = "(?:,| -|–| to| until| till| through| and)";
  if (!match(text, ONGOING) && (m = match(text, `(?:(?:since|from|began|started|it began|it started)(?: in| on)? |in |on )?(.+?)(?:${leads}*(?: -|–| to| until| till| through| and) (?:${ONGOING})|${leads}* (?:it'?s |i'?m )*(?:still(?: (?:going|on|here|there|ongoing|today|now))?|ongoing)(?: on)?)`))) {
    const start = one(m[1]);
    if (start) return { start, end: "ongoing" };
  }
  if ((m = match(text, "(?:ever )?since(?: about)? (.+)"))) {
    const start = one(/since about/i.test(text) ? `about ${m[1]}` : m[1]);
    if (start) return { start, end: "ongoing" };
  }
  // The beginning, and an end nobody remembers.
  if ((m = match(text, `(from |since |began |started )?(?:in )?(.+?)((?:,| -|–| to| until| till| and| but)*) (${FORGOTTEN}|end unknown)`)) &&
    // Doubt about the date itself makes it "around", and not a stretch.
    (m[1] || /to|un|till|-|–/i.test(m[3]) || ABOUT_AN_END.test(m[4]))) {
    const start = one(m[2]);
    if (start) return { start, end: "unknown" };
  }
  // Both.
  if ((m = match(text, "(?:from )?(.+?) ?(?: to | until | till | through | thru |–|—| - |, ended(?: in)? ) ?(.+)")) ||
    (m = match(text, `(${YEAR}s?)-(${YEAR}s?|\\d{2})`)) || (m = match(text, `(?:from )?(${MONTH})-(${MONTH}(?:,? ${YEAR})?)`))) {
    // The last two patterns have groups of their own, so take the outer ones.
    const [first, second] = m.length > 3 ? [m[1], m[3]] : [m[1], m[2]];
    // "2009-06" is a month. "2003-07" could be one too, and people write years that way.
    if (m.length > 3 && /^\d{4}$/.test(first) && /^\d{2}$/.test(second) && Number(second) <= 12 && Number(second) < Number(first.slice(2))) return null;
    const both = pair(first, second, one, context);
    if (both && !isLaterInMonth(first, second, both)) return { start: both[0], end: both[1] };
  }
  // "9am-11am", "yesterday 9-11am". Without a space only two times of day are a stretch: "June 3-5pm" could be more than one.
  // "3-4 June 2009 9am" is two days.
  m = match(text, "(?:from )?(.*(?:\\d|m\\.?|noon|midnight|midday))[-–]((?:\\d|noon|mid).*)");
  const began = m && clockIn(undoubted(m[1]).text, context);
  if (m && began && (!began.isBare || /^(?:\d{1,2}(?::\d{2}| ?[ap]\.?m)|noon|mid)/i.test(m[2]))) {
    const both = clockPair(m[1], m[2], one, context);
    if (both) return { start: both[0], end: both[1] };
  }
  // "June 5-9 2023".
  if ((m = match(text, `(${MONTH} (?:the )?${DAY})-((?:${MONTH} )?${DAY}(?:,? \\d{4})?)`)) && Number(m[6]) <= 31) {
    const both = pair(m[1], m[4], one, context);
    if (both) return { start: both[0], end: both[1] };
  }
  if ((m = match(text, "(?:from|began|started|it began|it started)(?: in| on)? (.+)"))) {
    const start = one(m[1]);
    if (start) return { start, end: "unknown" };
  }
  return null;
}

/** "Late June to June 5": a part of a month is stored as the month, so only the words say it comes after the 5th. */
function isLaterInMonth(first: string, second: string, [{ from: a }, { from: b }]: [GivenDate, GivenDate]): boolean {
  const partOfMonth = (words: string) => {
    const part = new RegExp(PART_OF_A_MONTH, "i").exec(words)?.[0];
    return !part ? null : /early|start|beg/i.test(part) ? [1, 10] : /mid/i.test(part) ? [11, 20] : [21, 31];
  };
  const [start, end] = [partOfMonth(first), partOfMonth(second)];
  if ((!start && !end) || a.year !== b.year || a.month !== b.month) return false;
  return (start?.[0] ?? a.day ?? 1) > (end?.[1] ?? b.day ?? 31);
}

const SAYS_A_YEAR = /\b\d{4}\b|\bad \d{1,3}\b|'\d{2}\b|\b(?:ago|last|this|today|tonight|yesterday|now)\b/i;
const HAS_A_SEASON = new RegExp(`\\b(?:${MONTH}|${SEASON}|${HOLIDAY})(?:\\b|$)`, "i");

/** "June to August 2009", "June 3 to 9", "2003 to 07": each side takes from the other what it left out. */
function pair(first: string, second: string, read: (words: string) => GivenDate | null, context: WhenContext): [GivenDate, GivenDate] | null {
  const clocks = clockPair(first, second, read, context);
  if (clocks !== undefined) return clocks;
  const now = today(context).year;
  // "98" and "'98" in full, so that each side finds the year of the other.
  const inFull = (words: string) => words
    .replace(/'\d{2}\b/g, (year) => String(yearOf(year, now)))
    .replace(new RegExp(`^((?:about |around )?(?:${MONTH}(?: (?:the )?${DAY})?,? |${SEASON} (?:of )?)?)(${BARE_YEAR})$`, "i"), (all, lead: string) => lead + yearOf(all.slice(lead.length), now));
  let [a, b] = [inFull(first), inFull(second)];
  // What was not completed below is read as they put it, since their words stay with it.
  const asSaid = new Map([[a, first], [b, second]]);
  const one = (words: string) => read(asSaid.get(words) ?? words);
  const era = / ?\b(bc|bce)$/i.exec(b)?.[1];
  if (era && /^(?:about |around )?\d[\d,]*$/i.test(a)) a = `${a} ${era}`;
  const begins = /^(?:about |around )?(\d{4})$/i.exec(a)?.[1] ?? (HAS_A_SEASON.test(a) ? /\b(\d{4})$/.exec(a)?.[1] : undefined);
  if (begins && /^\d{1,2}$/.test(b)) {
    // "June 3, 2009 to 9" is about the 9th, and so is "9am June 3, 2009 to 15". "June 2009 to 9" could be anything.
    const day = /^(?:at )?(?:\d{1,2}(?::\d{2}| ?[ap]\.?m\b)|noon\b|midday\b|midnight\b)/i.test(a) || new RegExp(`^(?:${MONTH} (?:the )?${DAY}|${DAY} (?:of )?${MONTH}),? \\d{4}$`, "i").test(a);
    if (!day) {
      if (b.length === 1 && HAS_A_SEASON.test(a)) return null;
      const year = Number(begins.slice(0, 4 - b.length) + b);
      // "1998 to 02" went into the next century, unless that has not come yet.
      b = String(b.length === 2 && year < Number(begins) && year + 100 <= now ? year + 100 : year);
    }
  }
  const month = new RegExp(`\\b${MONTH}`, "i").exec(a)?.[0];
  if (month && match(b, `${DAY}(?:,? \\d{4})?`) && !/^\d{4}$/.test(b)) {
    // "June 28 to 3" does not say which month the 3rd is in.
    const day = Number(/\b(\d{1,2})(?:st|nd|rd|th)?\b(?!\d)/i.exec(a)?.[1] ?? 0);
    if (parseInt(b, 10) < day) return null;
    b = `${month} ${b}`;
  }

  const yearIn = (words: string) => Number(/\b(\d{4})\b/.exec(words)?.[1] ?? 0) || null;
  const lacks = (words: string) => HAS_A_SEASON.test(words) && !SAYS_A_YEAR.test(words);
  const [start, end] = [one(a), one(b)];
  const [startYear, endYear] = [yearIn(a), yearIn(b)];
  // The year that was left out is the other side's, or the one next to it when New Year is between them.
  if (lacks(a) && (endYear || lacks(b))) {
    const year = endYear ?? end?.from.year;
    if (year === undefined) return null;
    const [same, before] = [one(`${a} ${year}`), one(`${a} ${year - 1}`)];
    const fits = same && end && !isBackwards(same, end) ? same : before;
    return fits && end && [fits, end];
  }
  if (lacks(b) && startYear) {
    const [same, after] = [one(`${b} ${startYear}`), one(`${b} ${startYear + 1}`)];
    const fits = start && same && !isBackwards(start, same) ? same : after;
    return start && fits && [start, fits];
  }
  return start && end && [start, end];
}

const DAY_MINUTES = 24 * 60;

/**
 * "June 3 9am to 11am", "last night 10pm to 2am", "9am to 5": a side that is only a time of day is on
 * the other side's day, or the next one if that would be before the start. With no day at all it is
 * the last time it was over. Undefined when neither side is only a time of day, and null when it could
 * be either half of the day.
 */
function clockPair(first: string, second: string, read: (words: string) => GivenDate | null, context: WhenContext): [GivenDate, GivenDate] | null | undefined {
  // "Yesterday from 8am to 10am".
  const start = undoubted(first.replace(/ from (?=(?:about |around )?(?:\d|noon|mid))/i, " "));
  const end = undoubted(second);
  // Whoever says "am" once counts to 12, wherever they are.
  const isTwelve = countsToTwelve(context.locale) || /\d ?[ap]\.?m\b|\b(?:noon|midday)\b/i.test(`${first} ${second}`);
  const [a, b] = [clockIn(start.text, context, isTwelve), clockIn(end.text, context, isTwelve)];
  // "10" is a time only beside one that surely is.
  if (!b || (b.isBare && (a?.isBare ?? true)) || (a?.day !== null && b.day !== null)) return undefined;

  const minutes = ({ hours, minute = 0 }: Clock) => hours.map((hour) => hour * 60 + minute);
  /** The end is the first time the clock read that after the start. */
  const until = (from: number) => minutes(b).map((at) => {
    const to = Math.floor(from / DAY_MINUTES) * DAY_MINUTES + (at % DAY_MINUTES);
    return { from, to: to > from ? to : to + DAY_MINUTES };
  }).reduce((least, one) => (one.to < least.to ? one : least));
  const dateOf = (clockTime: Clock, day: number, at: number, about: boolean): GivenDate =>
    ({ ...plain(clock(day, Math.floor(at / 60), clockTime.minute, context)), about });

  // "9am June 3 to 11" could end at 11 or on the 11th.
  if (a && !a.isDayFirst && b.isBare && HAS_A_SEASON.test(first)) return null;

  if (!a) {
    // "Yesterday evening until 2am".
    const date = read(first);
    if (!date || date.from.day === undefined || (date.to && date.from.hour === undefined)) return undefined;
    const { year, month, day, hour, minute = 0 } = date.from;
    if (hour === undefined && b.hours.length > 1) return null;
    const on = daysFromCivil(year, month!, day);
    // A whole day goes on into its night: "yesterday to 2am" ended today.
    const from = hour === undefined ? PARTS.morning[0] * 60 - 1 : hour * 60 + minute;
    return [date, dateOf(b, on, until(from).to, end.about)];
  }

  // The small hours of a night are the next day's.
  const starts = minutes(a).map((at) => (a.day === null && b.part === "night" && at < PARTS.morning[0] * 60 ? at + DAY_MINUTES : at));
  const shortest = starts.map(until).reduce((least, one) => (one.to - one.from < least.to - least.from ? one : least));
  const on = (day: number, { from, to } = shortest): [GivenDate, GivenDate] => [dateOf(a, day, from, start.about), dateOf(b, day, to, end.about)];
  const day = a.day ?? b.day;
  if (day !== null) {
    if (a.hours.length > 1 && b.hours.length > 1) return null;
    // "10pm to 2am today" and "10pm to 2am this morning" began yesterday, and "10pm to June 4 2am" on the 3rd.
    const isOfTheEnd = a.day === null && b.part !== "night" && shortest.to >= DAY_MINUTES && (b.isDayFirst || b.part !== null || isAhead(on(day)[0], context));
    return on(isOfTheEnd ? day - 1 : day);
  }
  const { days } = today(context);
  const last = starts.map(until).filter(({ from, to }) => to - from === shortest.to - shortest.from)
    .flatMap((stretch) => [0, 1, 2].map((back) => ({ stretch, back })))
    .filter(({ stretch, back }) => !isAhead(on(days - back, stretch)[1], context))
    .reduce((latest, one) => (one.stretch.to - one.back * DAY_MINUTES > latest.stretch.to - latest.back * DAY_MINUTES ? one : latest));
  return on(days - last.back, last.stretch);
}

/** Whether it ends before it begins, going by the calendar alone. */
function isBackwards({ from }: GivenDate, end: GivenDate): boolean {
  const to = end.to ?? end.from;
  return to.year !== from.year ? to.year < from.year
    : (to.month ?? 12) !== (from.month ?? 1) ? (to.month ?? 12) < (from.month ?? 1) : (to.day ?? 31) < (from.day ?? 1);
}

function joined(first: GivenDate, last: GivenDate): GivenDate {
  return { v: 1, from: first.from, to: last.to ?? last.from, about: first.about || last.about };
}

// --- one date ---

const ROUGHLY = /^(?:like|about|around|roughly|approximately|circa|ca\.?|c\.|~|maybe|probably|perhaps|i think|i guess)[\s,]*/i;

/** The words without what says how sure they are of them. */
function undoubted(input: string): { text: string; about: boolean } {
  let text = input.trim().replace(/^(?:it was |this was |sometime |some time |somewhere )+/i, "");
  let about = false;
  for (;;) {
    const next = text.replace(/^(?:in|on|during|back in|sometime|some time)\s+/i, "").replace(ROUGHLY, () => ((about = true), ""));
    if (next === text) break;
    text = next;
  }
  const ish = /^(.*\d{4})(?:-?ish| or so| or thereabouts)$/i.exec(text);
  if (ish) [text, about] = [ish[1], true];
  text = text.replace(/,? (?:i think|or so|maybe|probably)$/i, () => ((about = true), ""));
  const doubt = new RegExp(`(?:,| -| but| and)* ?(${FORGOTTEN})$`, "i").exec(text);
  if (doubt && doubt.index > 0 && !ABOUT_AN_END.test(doubt[1])) {
    text = text.slice(0, doubt.index);
    // Not knowing the day takes nothing from the month.
    if (!/\b(?:day|date|month|time|hour|exact(?:ly)?)\b/i.test(doubt[1])) about = true;
  }
  return { text, about };
}

/** `mayLast` when these are all the words, since the end of a stretch does not go on for two weeks. */
function readDate(input: string, context: WhenContext, mayLast = false): GivenDate | "birth" | null {
  const { text: said, about } = undoubted(input);
  const now = today(context);
  const { year, month } = monthsBack(now.year, now.month, 1);
  // "Late last year" is read as late in that year, and "the end of last month" in that month.
  const text = said.replace(/(?<=\S )(?<!\b(?:the|my|our|your|his|her|their) )(this|last) (year|month)$/i, (_, which: string, unit: string) => {
    const isLast = /last/i.test(which);
    return /year/i.test(unit) ? `${now.year - (isLast ? 1 : 0)}` : isLast ? monthWords(year, month!) : monthWords(now.year, now.month);
  });
  const read = readPlain(text, context) ?? (mayLast ? readLasting(text, context) : null);
  if (!read || read === "birth") return read;
  const { date, keep } = read;
  const kept = keep ? (about ? `around ${text}` : text) : date.said;
  return { v: 1, from: date.from, ...(date.to && { to: date.to }), about: about || date.about, ...(kept && { said: kept }) };
}

function readPlain(text: string, context: WhenContext): Read | "birth" | null {
  return (
    readRecent(text, context) ?? readAgo(text, context) ?? readCalendar(text, context) ?? readClock(text, context) ??
    readYears(text, context) ?? readAge(text, context) ?? readKnown(text, context)
  );
}

function readRecent(text: string, context: WhenContext): Read | null {
  const now = today(context);
  const say = (part: Part, days: number): Read => ({ date: partOf(days, part, partWords(part, days, context), context) });
  let m: RegExpExecArray | null;
  if (match(text, "just now|now|right now|a moment ago|this moment|this minute")) return { date: justNow(context) };
  if (match(text, "today")) return { date: plain(dayOf(now.days)) };
  if (match(text, "tonight")) {
    // From the evening on: nobody said which part.
    const days = tonight(context);
    return { date: hoursOf(days, PARTS.evening[0], PARTS.night[1], partWords("night", days, context), context) };
  }
  if (match(text, "last night")) return say("night", now.days - 1);
  if ((m = match(text, `this ${PART}`))) return say(m[1].toLowerCase() as Part, now.days);
  const back = /^(?:the )?day before yesterday\b/i.test(text) ? 2 : /^yesterday\b/i.test(text) ? 1 : 0;
  if (back > 0) {
    const rest = text.replace(/^(?:the )?(?:day before )?yesterday ?/i, "");
    if (!rest) return { date: plain(dayOf(now.days - back)) };
    if ((m = match(rest, `(?:in the |at )?${PART}`))) return say(m[1].toLowerCase() as Part, now.days - back);
    return null;
  }
  if ((m = match(text, `(?:this|last|on)? ?${WEEKDAY}(?: ${PART})?`))) {
    // "Friday" on a Friday is a week ago, since today would be "today".
    const past = (weekdayOf(now.days) - weekdayNumber(m[1]) + 7) % 7 || 7;
    return m[2] ? say(m[2].toLowerCase() as Part, now.days - past) : { date: plain(dayOf(now.days - past)) };
  }
  if ((m = match(text, "(this|last) (week|weekend|month|year)"))) {
    const last = m[1].toLowerCase() === "last" ? 1 : 0;
    const unit = m[2].toLowerCase();
    if (unit === "year") return { date: plain({ year: now.year - last }) };
    if (unit === "month") return { date: plain(monthsBack(now.year, now.month, last)) };
    const monday = now.days - ((((now.days + 3) % 7) + 7) % 7) - 7 * last;
    if (unit === "week") return { date: range(dayOf(monday), dayOf(last ? monday + 6 : now.days)) };
    // The weekend gone by, unless it is that weekend now.
    const saturday = !last && now.days >= monday + 5 ? monday + 5 : last ? monday + 5 : monday - 2;
    return { date: range(dayOf(saturday), dayOf(Math.min(saturday + 1, now.days))) };
  }
  if ((m = match(text, `(this|last)? ?${SEASON}`))) {
    const season = seasonName(m[2]);
    // Said in December, "this winter" would otherwise come back as "winter 2027".
    const named = (year: number) => (season === "winter" ? `winter ${year - 1}–${String(year % 100).padStart(2, "0")}` : `${season} ${year}`);
    const inYear = (year: number) => seasonOf(season, year, named(year));
    const latest = [now.year + 1, now.year].find((year) => !isAhead(inYear(year), context)) ?? now.year - 1;
    const running = inYear(latest).to!;
    const isNow = running.year * 12 + running.month! >= now.year * 12 + now.month;
    return { date: inYear(m[1]?.toLowerCase() === "last" && isNow ? latest - 1 : latest) };
  }
  return null;
}

/** The day tonight began on. Past midnight it was the day before. */
function tonight(context: WhenContext): number {
  const { days, hour } = today(context);
  return hour < PARTS.morning[0] ? days - 1 : days;
}
const partWords = (part: Part, days: number, { locale }: WhenContext) => `the ${part} of ${dayWords(days, locale)}`;
const dayWords = (days: number, locale: string) => formatGiven(plain(dayOf(days)), locale);

function readAgo(text: string, context: WhenContext): Read | null {
  const m = match(text, `${COUNT} (minute|hour|day|week|month|year|decade)s? (?:ago|back)`);
  if (!m) return null;
  const { year, month, days } = today(context);
  const count = countOf(m[1]);
  const about = /couple|few|several/i.test(m[1]);
  const read = (from: PartialDate, rough = about): Read => ({ date: { ...plain(from), about: rough } });
  switch (m[2].toLowerCase()) {
    case "minute":
    case "hour": {
      const seconds = count * (/^m/i.test(m[2]) ? 60 : 3600);
      return { date: { ...justNow({ ...context, now: add(context.now, -seconds) }), about: true } };
    }
    case "day":
      return read(dayOf(days - count));
    case "week":
      return read(dayOf(days - 7 * count), true);
    case "month":
      return read(monthsBack(year, month, count), about || count >= 6);
    case "year":
      // "Ten years ago" is a round number, and "three years ago" is a year.
      return read({ year: year - count }, about || count % 10 === 0);
    default:
      return read({ year: year - 10 * count }, true);
  }
}

/** Months, days, seasons, and holidays, with a year or the last time they came. */
function readCalendar(text: string, context: WhenContext): Read | null {
  const now = today(context);
  const latest = (month: number, day = 1) => (month > now.month || (month === now.month && day > now.day) ? now.year - 1 : now.year);
  const dated = (year: number, month: number, day: number): Read | null =>
    isRealDay(year, month, day) ? { date: plain({ year, month, day }) } : null;
  let m: RegExpExecArray | null;

  // "Monday, March 3 2025". Where the two do not agree, nobody can say which was meant.
  if ((m = match(text, `${WEEKDAY},? (.+)`))) {
    const read = readCalendar(m[2], context);
    const { year, month, day } = read?.date.from ?? {};
    return read && !read.date.to && day !== undefined && weekdayOf(daysFromCivil(year!, month!, day)) === weekdayNumber(m[1]) ? read : null;
  }
  if ((m = match(text, `${MONTH}(?:,? (?:of )?${YEAR})?`))) {
    const month = monthNumber(m[1]);
    return { date: plain({ year: m[2] ? yearOf(m[2], now.year) : latest(month), month }) };
  }
  // No day was said, so it is that month, in their words. Those need the year.
  if ((m = match(text, `${PART_OF_A_MONTH}(?:,? (?:of )?${YEAR})`))) {
    return { date: plain({ year: yearOf(m[2], now.year), month: monthNumber(m[1]) }), keep: true };
  }
  // "June 09" is a day or a year.
  if (match(text, `(?:the )?${MONTH} 0\\d`)) return null;
  if ((m = match(text, `(?:the )?${MONTH} (?:the )?${DAY}(?:,? ${YEAR})?`))) {
    const month = monthNumber(m[1]);
    return dated(m[3] ? yearOf(m[3], now.year) : latest(month, Number(m[2])), month, Number(m[2]));
  }
  if ((m = match(text, `(?:the )?${DAY} (?:of )?${MONTH}(?:,? ${YEAR})?`))) {
    const month = monthNumber(m[2]);
    return dated(m[3] ? yearOf(m[3], now.year) : latest(month, Number(m[1])), month, Number(m[1]));
  }
  if ((m = match(text, "(\\d{4})-(\\d{2})")) && Number(m[2]) >= 1 && Number(m[2]) <= 12) return { date: plain({ year: Number(m[1]), month: Number(m[2]) }) };
  if ((m = match(text, "(\\d{4})-(\\d{1,2})-(\\d{1,2})"))) return dated(Number(m[1]), Number(m[2]), Number(m[3]));
  if ((m = match(text, "(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4}|\\d{2})"))) {
    const [first, second] = [Number(m[1]), Number(m[2])];
    const year = yearOf(m[3].length === 2 ? `'${m[3]}` : m[3], now.year);
    // One order may be no date at all, and then it was the other.
    const orders: [number, number][] = context.dayFirst ? [[second, first], [first, second]] : [[first, second], [second, first]];
    return dated(year, ...orders[0]) ?? dated(year, ...orders[1]);
  }
  if ((m = match(text, `(\\d{1,2})/(\\d{4})`)) && Number(m[1]) >= 1 && Number(m[1]) <= 12) return { date: plain({ year: Number(m[2]), month: Number(m[1]) }) };
  if ((m = match(text, `(?:the )?${SEASON} (?:of |in )?${YEAR}`))) {
    return { date: seasonOf(seasonName(m[1]), yearOf(m[2], now.year), text), keep: true };
  }
  if ((m = match(text, `(last )?(${HOLIDAY})(?:,? (?:of |in )?${YEAR})?`))) {
    const [month, day] = HOLIDAYS[m[2].toLowerCase()];
    if (m[3]) return { date: plain({ year: yearOf(m[3], now.year), month, day }), keep: true };
    // "Last Christmas", said on Christmas, is not today.
    const isToday = month === now.month && day === now.day;
    return dated(latest(month, day) - (m[1] && isToday ? 1 : 0), month, day);
  }
  return null;
}

/** A time of day as said, and the day beside it. */
interface Clock {
  /** Null when it was left out. */
  day: number | null;
  /** The hours it can be, counted from the start of that day. "5:30" is either half of the day, where people do not count to 24. */
  hours: number[];
  minute?: number;
  /** Only "5", which could be anything. */
  isBare: boolean;
  /** The day was said before the time. */
  isDayFirst: boolean;
  /** The part of the day beside it. A night runs past midnight. */
  part: Part | null;
}

function clockIn(input: string, context: WhenContext, isTwelve = countsToTwelve(context.locale)): Clock | null {
  // Midnight alone is the last one. With a day beside it, it could be either end of that day.
  const text = input.replace(/\b(?:12 ?)?noon\b|\bmidday\b/i, "12 pm").replace(/^(?:at )?midnight$/i, "12 am");
  const alone = match(text, `(?:at )?${CLOCK}`);
  const after = match(text, `(.+?),? (?:at )?${CLOCK}`);
  const before = match(text, `(?:at )?${CLOCK},? (?:on )?(.+)`);
  const dayFirst = after?.slice(1, 5);
  const ways = alone ? [["", ...alone.slice(1, 4)]] : [...(dayFirst ? [dayFirst] : []), ...(before ? [[before[4], ...before.slice(1, 4)]] : [])];
  const isBare = ([, , minute, half]: string[]) => !minute && !half;
  for (const way of ways.toSorted((a, b) => Number(isBare(a)) - Number(isBare(b)))) {
    const [rest, digits, minutes, letters] = way;
    const { day, part } = rest ? partIn(rest, context) : { day: null, part: null };
    if (rest && day === null) continue;
    let hour = Number(digits);
    const minute = minutes ? Number(minutes) : undefined;
    const half = letters?.toLowerCase()[0];
    if (isBare(way) && isTwelve && (hour > 12 || hour === 0)) continue;
    if (hour > (half ? 12 : 23) || (half && hour === 0) || (minute ?? 0) > 59) return null;
    if (half) hour = (hour % 12) + (half === "p" ? 12 : 0);
    const isEither = !half && hour >= 1 && hour <= 12 && !digits.startsWith("0") && isTwelve;
    const all = isEither ? [(hour % 12) + 12, hour % 12] : [hour];
    const hours = part ? all.map((h) => (part === "night" && h < PARTS.morning[0] ? h + 24 : h)).filter((h) => h >= CLOCK_PARTS[part][0] && h <= CLOCK_PARTS[part][1]) : all;
    return hours.length > 0 ? { day, hours, minute, isBare: isBare(way), isDayFirst: way === dayFirst, part } : null;
  }
  return null;
}

/** The hours people put in each part when they say the time as well: "3am this morning", "6pm this afternoon". */
const CLOCK_PARTS: Record<Part, [number, number]> = { morning: [0, 11], afternoon: [12, 18], evening: [16, 23], night: [PARTS.evening[0], PARTS.night[1]] };

/** The day beside a time, and the part of it: "this morning", "last night", "June 3 2009 in the evening". */
function partIn(words: string, context: WhenContext): { day: number | null; part: Part | null } {
  if (/^tonight$/i.test(words)) return { day: tonight(context), part: "night" };
  const m = match(words, `(.+?)(?:,| in the| at)? ${PART}`);
  if (!m) return { day: dayIn(words, context), part: null };
  const { days } = today(context);
  const day = /^this$/i.test(m[1]) ? days : /^last$/i.test(m[1]) ? (/night/i.test(m[2]) ? days - 1 : null) : dayIn(m[1], context);
  return { day, part: m[2].toLowerCase() as Part };
}

/** The one day that words name, or null. */
function dayIn(words: string, context: WhenContext): number | null {
  const read = readRecent(words, context) ?? readCalendar(words, context);
  const from = read?.date.from;
  return read && !read.date.to && from?.day !== undefined && from.hour === undefined ? daysFromCivil(from.year, from.month!, from.day) : null;
}

/** Another date with a time of day beside it. */
function readClock(text: string, context: WhenContext): Read | null {
  const m = match(text, `(?:the )?${PART} of (?:the )?(.+)`);
  const turned = m ? null : match(text, `(.+?)(?:,| in the| at)? ${PART}`);
  const [part, words] = m ? [m[1], m[2]] : turned ? [turned[2], turned[1]] : [];
  if (part && words) {
    const days = dayIn(words, context);
    if (days !== null) return { date: partOf(days, part.toLowerCase() as Part, partWords(part.toLowerCase() as Part, days, context), context) };
  }

  const said = clockIn(text, context);
  // "Last night at 7" can only be the evening.
  if (!said || (said.isBare && !(said.part && /\bat \d{1,2}\b/i.test(text)))) return null;
  const { day, hours, minute } = said;
  if (day !== null) return hours.length > 1 ? null : { date: plain(clock(day, hours[0], minute, context)) };
  // Alone, it is the last time the clock read that.
  const { days } = today(context);
  const times = [days, days - 1].flatMap((on) => hours.map((hour) => plain(clock(on, hour, minute, context))));
  return { date: times.find((at) => !isAhead(at, context))! };
}

const countsToTwelve = (locale: string) => new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hour12 === true;

/** Years, decades, and centuries, and parts of them. */
function readYears(text: string, context: WhenContext): Read | null {
  const now = today(context);
  let m: RegExpExecArray | null;
  if ((m = match(text, `(?:the year )?${YEAR}`))) return { date: plain({ year: yearOf(m[1], now.year) }) };
  if ((m = match(text, "(\\d{1,3}(?:,\\d{3})+|\\d{1,9}) ?(bc|bce|ad|ce)"))) {
    const count = Number(m[1].replaceAll(",", ""));
    if (count < 1) return null;
    return { date: plain({ year: /^b/i.test(m[2]) ? 1 - count : count }) };
  }
  // Two years that touch are one loose date, and between any others there are years nobody named.
  if ((m = match(text, `${YEAR} or (?:in |maybe )?${YEAR}`))) {
    const [first, second] = [yearOf(m[1], now.year), yearOf(m[2], now.year)];
    return second === first + 1 ? { date: range({ year: first }, { year: second }), keep: true } : null;
  }
  const which = "(?:the )?(early|mid|middle|late|beginning|start|end)?(?:-| of | to late | )?(?:the )?";
  if ((m = match(text, which + DECADE))) {
    const short = m[2] ? Number(m[2]) : m[4] ? 20 + 10 * TENS.indexOf(m[4].toLowerCase()) : null;
    const first = m[3] ? Number(m[3]) : 1900 + short! + (1900 + short! + 100 <= now.year ? 100 : 0);
    const [from, to] = within(m[1], 10);
    // "The 20s" of a life still going are the ones that have begun.
    return { date: range({ year: first + from }, { year: first + to }), keep: true };
  }
  if ((m = match(text, `${which}(\\d{2}00|(?<=the )[1-9]00)'?s`)) || (m = match(text, `${which}(\\d{1,2}(?=st|nd|rd|th)|first)(?:st|nd|rd|th)? century`))) {
    const isHundreds = /00$/.test(m[2]);
    const first = isHundreds ? Number(m[2]) : ((parseInt(m[2], 10) || 1) - 1) * 100;
    // The 2000s are the ten years, as people say it, and the 1900s are the hundred.
    const count = first === 2000 && isHundreds ? 10 : 100;
    const [from, to] = within(m[1], count);
    return { date: range({ year: Math.max(1, first + from) }, { year: first + to }), keep: true };
  }
  if ((m = match(text, `(?:the )?(early|mid|middle|late|beginning|start|end|first half|second half)(?:-| of |(?<!beginning) in | )?(?:the year )?${YEAR}`))) {
    const year = yearOf(m[2], now.year);
    const [from, to] = /half/i.test(m[1]) ? (/first/i.test(m[1]) ? [1, 6] : [7, 12]) : /mid/i.test(m[1]) ? [5, 8] : /early|beg|start/i.test(m[1]) ? [1, 4] : [9, 12];
    return { date: range({ year, month: from }, { year, month: to }), keep: true };
  }
  return null;
}

/** "March 2025 for two weeks" was in that March, and nobody said on which days. */
function readLasting(text: string, context: WhenContext): Read | null {
  // The words are kept, so they have to say the year.
  const m = match(text, `(.*?${YEAR}),? (for (?:about |around )?${COUNT} (?:day|week|month)s?)`);
  const date = m && (readCalendar(m[1], context) ?? readYears(m[1], context))?.date;
  return m && date && date.from.day === undefined && !outlasts(m[3], date) ? { date, keep: true } : null;
}

/** "Between 1800 and 1809", which the disc says of those ten years, since "the 1800s" are a hundred. */
function readFirstTen(text: string): GivenDate | null {
  const m = match(text, "between (\\d{2}00) and (\\d{4})");
  return m && Number(m[2]) === Number(m[1]) + 9 ? inYears(Number(m[1]), 10, text) : null;
}

/** "Winter 2026–27", which is no stretch from one to the other. */
function readWinter(text: string): GivenDate | null {
  const m = match(text, "(?:the )?winter (?:of )?(\\d{4}) ?[-–/] ?(\\d{4}|\\d{2})");
  const year = m && Number(m[1]) + 1;
  return year && String(year).endsWith(m[2]) ? seasonOf("winter", year, text) : null;
}

/** The years of a decade or a century that "early" or "late" means, counted from its first. */
function within(which: string | undefined, count: number): [number, number] {
  const third = (share: number) => Math.round(count * share);
  if (!which) return [0, count - 1];
  if (/mid/i.test(which)) return [third(0.4), third(0.6)];
  return /early|beg|start/i.test(which) ? [0, third(0.3)] : [third(0.7), count - 1];
}

/** '95 is the last year that ended so. */
function yearOf(text: string, now: number): number {
  const digits = text.replace(/\D/g, "");
  if (digits.length > 2 || /^ad/i.test(text)) return Number(digits);
  const year = Math.floor(now / 100) * 100 + Number(digits);
  return year > now ? year - 100 : year;
}

const BORN = /^(?:i was |i am |i'm )?born(?:$|[,.!]| (?:in|on|at)\b)|^my birth\b|^birth$/i;

/** "When I was eight", from an entry on the line that says when they were born. */
function readAge(text: string, { known = [] }: WhenContext): Read | "birth" | null {
  const m = match(text, `(?:(?:the |my )?${SEASON} )?(?:when i was |i was |at age |age |aged )(about |around )?(\\d{1,3}|${NUMBERS.join("|")})(?: years old)?( or so)?`);
  if (!m) return null;
  const born = known.find(({ name }) => BORN.test(name.trim()))?.timing.start;
  if (!born || born === "unknown" || born.to) return "birth";
  const { year, month } = born.from;
  const age = countOf(m[3]);
  const about = born.about || Boolean(m[2] || m[4]);
  if (!m[1]) {
    const date = month === undefined
      ? range({ year: year + age }, { year: year + age + 1 })
      : range({ year: year + age, month }, { year: year + age + 1, month });
    return { date: { ...date, about }, keep: true };
  }
  const inYear = (when: number) => seasonOf(seasonName(m[1]), when, text);
  const first = inYear(year + age);
  // Their birthday may come after that season, and then it was the next one.
  const middle = first.to!.month! - 1;
  return { date: { ...(month !== undefined && month > middle ? inYear(year + age + 1) : first), about }, keep: true };
}

/** "In college", when something on the line is called that. */
function readKnown(text: string, { known = [] }: WhenContext): Read | null {
  const bare = (name: string) => name.toLowerCase().replace(/^(?:in|at|during|while in|while at|the|my|our)\s+/g, "").replace(/^(?:the|my|our)\s+/, "").trim();
  const wanted = bare(text);
  if (wanted.length < 3) return null;
  const { start, end } = known.find(({ name }) => bare(name) === wanted)?.timing ?? {};
  if (!start || start === "unknown" || end === "unknown" || end === "ongoing") return null;
  const last = end ?? start;
  const date: GivenDate = { v: 1, from: start.from, to: last.to ?? last.from, about: start.about || (end?.about ?? false) };
  return { date, keep: true };
}

