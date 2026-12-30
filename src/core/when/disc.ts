// Saying when by turning a disc: five rings, geared together like the hands of a watch, from decades and
// further back down to the hours of a day. They all show one time. How exact the answer is follows from
// the finest ring the person used: rings up to there are lit, and the others say nothing (VISION
// invariant 4). What is lit and what a turn or a tap means is here. How the disc looks, moves, and
// sounds is the screen's.
//
// The disc is a view of the answer and never a second one. `standing` says where it stands and gives no
// date back, so showing an answer cannot change it. A date comes only out of `dateAt`, after a finger.

import {
  add, AROUND_SECONDS, BIG_BANG, compare, diffSeconds, earliest, latest, moment, precisionOf, toLocal, unclippedExtent,
  type GivenDate, type LocalTime, type PartialDate,
} from "../time";
import { localBounds } from "../time/given-date";
import { monthTickLabel } from "../time/labels";
import { bigNumber, grouped, MILLION } from "../time/numbers";
import { civilFromDays, daysFromCivil, daysInMonth, inYears, isAhead, PART_NAMES, PARTS, plain, seasonOf, SEASONS, today, type Season, type WhenContext } from "./build";
import { deepYears, fromTo, isBetween, large, type Years } from "./deep";
import { covers, current, type Giving } from "./giving";
import { dayAt, decade, partIn, seasonIn, timeOn } from "./steps";

/** What can be said, coarse to fine. A minute has no marks of its own: it stands between the hours. */
export const GRAINS = ["far", "year", "season", "month", "day", "part", "hour", "minute"] as const;
export type Grain = (typeof GRAINS)[number];
/** What is engraved on each ring, from the rim inward. */
export const RINGS = [["far"], ["year"], ["season", "month"], ["day"], ["part", "hour"]] as const satisfies readonly (readonly Grain[])[];

const rank = (grain: Grain | null) => (grain === null ? -1 : GRAINS.indexOf(grain));

/**
 * A time on the disc: the wall clock and calendar, but each day begins at 5 in the morning, so that the
 * small hours stand with the night before them.
 */
export type DiscTime = LocalTime;
const DAWN = PARTS.morning[0] * 3600;
const DAY = 86_400;

export interface Disc {
  readonly context: WhenContext;
  readonly now: DiscTime;
  /** The outer ring: powers of ten closing up like a slide rule, centuries, then decades from 1800. */
  readonly far: readonly Years[];
  /** Before the year 1 the ring of years has a second figure to the outer ring's one: 66 million. */
  readonly deep: readonly Years[];
}

/** From here on the outer ring has decades. */
const DECADES_FROM = 1800;

export function discAt(context: WhenContext): Disc {
  const local = toLocal(context.now, context.zones.viewer);
  const { year } = today(context);
  const far = deepYears(1, year);
  for (let first = 0; first < DECADES_FROM; first += 100) far.push({ first: Math.max(1, first), last: first + 99 });
  for (let first = DECADES_FROM; first <= year; first += 10) far.push({ first, last: first + 9 });
  return { context, now: add(local, -DAWN), far, deep: deepYears(2, year) };
}

// --- marks. Each grain's marks are numbered in the order of time ---

const yearOf = (at: DiscTime) => civilFromDays(at.day).year;
/** The last of `count` things that is not past what `isBy` tells. They stand in order. */
function lastBy(count: number, isBy: (i: number) => boolean): number {
  let [low, high] = [0, count - 1];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (isBy(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}
const deepAt = ({ deep }: Disc, i: number) => deep[i + deep.length - 1];

/** The mark of a grain that a time stands at. */
export function markAt(disc: Disc, grain: Grain, at: DiscTime): number {
  const { year, month } = civilFromDays(at.day);
  const inYear = (marks: readonly Years[]) => lastBy(marks.length, (i) => marks[i].first <= year);
  switch (grain) {
    case "far": return inYear(disc.far);
    case "year": return year >= 1 ? year : inYear(disc.deep) - disc.deep.length + 1;
    case "season": return Math.floor((year * 12 + month) / 3);
    case "month": return year * 12 + month - 1;
    case "day": return at.day;
    case "part": return at.day * 4 + PART_NAMES.findIndex((part) => at.sec < (PARTS[part][1] + 1) * 3600 - DAWN);
    case "hour": return at.day * 24 + Math.floor(at.sec / 3600);
    case "minute": return at.day * 1440 + Math.floor(at.sec / 60);
  }
}

export interface Span {
  from: DiscTime;
  /** The first time after it. */
  to: DiscTime;
}
const years = ({ first, last }: Years): Span => ({ from: moment(daysFromCivil(first, 1, 1), 0), to: moment(daysFromCivil(last + 1, 1, 1), 0) });
/** Months counted from the year 0. */
const monthFrom = (all: number) => moment(daysFromCivil(Math.floor(all / 12), all - Math.floor(all / 12) * 12 + 1, 1), 0);

export function spanOf(disc: Disc, grain: Grain, i: number): Span {
  const each = (seconds: number, perDay: number): Span => {
    const day = Math.floor(i / perDay);
    return { from: moment(day, (i - day * perDay) * seconds), to: moment(day, (i - day * perDay + 1) * seconds) };
  };
  switch (grain) {
    case "far": return years(disc.far[i]);
    case "year": return years(i >= 1 ? { first: i, last: i } : deepAt(disc, i));
    case "season": return { from: monthFrom(i * 3 - 1), to: monthFrom(i * 3 + 2) };
    case "month": return { from: monthFrom(i), to: monthFrom(i + 1) };
    case "day": return each(DAY, 1);
    case "part": {
      const day = Math.floor(i / 4);
      const [first, last] = PARTS[PART_NAMES[i - day * 4]];
      return { from: moment(day, first * 3600 - DAWN), to: moment(day, (last + 1) * 3600 - DAWN) };
    }
    case "hour": return each(3600, 24);
    case "minute": return each(60, 1440);
  }
}

/** The gearing: where a grain's ring stands at a time, in marks and parts of one. The screen gives a mark its width. */
export function placeAt(disc: Disc, grain: Grain, at: DiscTime): number {
  const i = markAt(disc, grain, at);
  const { from, to } = spanOf(disc, grain, i);
  return i + diffSeconds(at, from) / diffSeconds(to, from);
}
export function timeAt(disc: Disc, grain: Grain, place: number): DiscTime {
  const [least, most] = grain === "far" ? [0, disc.far.length - 1] : grain === "year" ? [1 - disc.deep.length, Infinity] : [-Infinity, Infinity];
  const i = Math.min(most, Math.max(least, Math.floor(place)));
  const { from, to } = spanOf(disc, grain, i);
  return add(from, Math.min(1, Math.max(0, place - i)) * diffSeconds(to, from));
}

/** The date a mark says, with the same words and fields however the disc came there. */
function dateOf(disc: Disc, grain: Grain, i: number): GivenDate {
  const { context } = disc;
  const day = (perDay: number) => Math.floor(i / perDay);
  switch (grain) {
    case "far": {
      const { first, last, count, next } = disc.far[i];
      if (count !== undefined) return inYears(first, last - first + 1, `${fromTo(count, next!)} years ago`);
      if (last - first === 9) return decade(first);
      return inYears(first, last - first + 1, first === 1 ? "the first century" : `the ${first}s`);
    }
    case "year": {
      if (i >= 1) return plain({ year: i });
      const { first, last, count } = deepAt(disc, i);
      return inYears(first, last - first + 1, `about ${large(count!)} years ago`);
    }
    case "season": {
      const [year, season] = [day(4), (Object.keys(SEASONS) as Season[])[i - day(4) * 4]];
      // "Winter 2027" would read as still to come while it is December 2026.
      return year > today(context).year ? seasonOf(season, year, `${season} ${year - 1}–${String(year).slice(-2)}`) : seasonIn(year, season);
    }
    case "month": return plain({ year: day(12), month: i - day(12) * 12 + 1 });
    case "day": return dayAt(i);
    case "part": return partIn(day(4), PART_NAMES[i - day(4) * 4], context);
    case "hour": {
      const hour = i - day(24) * 24 + PARTS.morning[0];
      return timeOn(day(24) + Math.floor(hour / 24), hour % 24, undefined, context);
    }
    case "minute": {
      const hour = Math.floor((i - day(1440) * 1440) / 60) + PARTS.morning[0];
      return timeOn(day(1440) + Math.floor(hour / 24), hour % 24, i - Math.floor(i / 60) * 60, context);
    }
  }
}

/** Kept, since a wheel that turns asks for dozens in every frame. */
const formats = new Map<string, Intl.DateTimeFormat>();
function written(part: "weekday" | "hour", seconds: number, locale: string): string {
  const key = `${part} ${locale}`;
  let format = formats.get(key);
  if (!format) formats.set(key, format = new Intl.DateTimeFormat(locale, { ...(part === "hour" ? { hour: "numeric" } : { weekday: "short" }), calendar: "gregory", timeZone: "UTC" }));
  return format.formatToParts(seconds * 1000).find(({ type }) => type === part)!.value;
}

/** What is engraved at a mark, as the person's phone writes it. */
export interface Engraved {
  text: string;
  /** Smaller, beside it: the weekday of a day, or "million". */
  small?: string;
  /** Marks this close are not all named. This one shows its name only while the disc stands at it. */
  quiet?: boolean;
}
export function engraved(disc: Disc, grain: Exclude<Grain, "minute">, i: number): Engraved {
  const { locale } = disc.context;
  const deep = (count: number): Engraved => {
    const [text, small] = count < MILLION ? [grouped.format(count / 1000), "thousand"] : bigNumber(count).split(" ");
    return { text, small };
  };
  switch (grain) {
    case "far": {
      const { first, last, count } = disc.far[i];
      if (count !== undefined) return { ...deep(count), ...(count < 10e9 && !/^[1235]/.test(String(count)) && { quiet: true }) };
      if (first === 1) return { text: "1–99", quiet: true };
      const isClose = last - first === 9 ? first < 1900 && first % 20 !== 0 : first < 1000 && first % 200 !== 0;
      return { text: `${first}s`, ...(isClose && { quiet: true }) };
    }
    case "year": return i >= 1 ? { text: String(i) } : deep(deepAt(disc, i).count!);
    case "season": return { text: Object.keys(SEASONS)[i - Math.floor(i / 4) * 4] };
    case "month": return { text: monthTickLabel(monthFrom(i), locale) };
    case "day": return { text: String(civilFromDays(i).day), small: written("weekday", (i - Math.floor(i / 7) * 7) * DAY, locale) };
    case "part": return { text: PART_NAMES[i - Math.floor(i / 4) * 4] };
    // The parts of the day over it say which half it is.
    case "hour": return { text: written("hour", ((i - Math.floor(i / 24) * 24) * 3600 + DAWN) % DAY, locale) };
  }
}

// --- where it stands ---

export interface Stand {
  readonly at: DiscTime;
  /** The finest thing that is said, or null when nothing is. */
  readonly said: Grain | null;
}
/** Whether a grain is part of what is said. A season is only that when nothing finer took its place. */
export const isLit = ({ said }: Stand, grain: Grain) => rank(grain) <= rank(said) && !(grain === "season" && said !== "season");

/** Before it the finer rings say nothing. */
const FIRST_DAY = moment(daysFromCivil(1, 1, 1), 0);
/** The months, days, and hours have nothing to say about a time this long ago. */
export const isBlank = ({ at }: Stand, grain: Grain) => yearOf(at) < 1 && rank(grain) > rank("year");

/** What a date covers on the disc. A date with no clock time is its whole days. */
function spanIn({ from, to }: GivenDate): Span {
  const shift = (date: PartialDate, at: LocalTime) => (date.hour === undefined ? at : add(at, -DAWN));
  const last = to ?? from;
  return { from: shift(from, localBounds(from).start), to: shift(last, localBounds(last).end) };
}

/** Up to where a ring turns. The date changes at midnight, and from then on it can be said, although the night is not over. */
function present({ context, now }: Disc, grain: Grain): DiscTime {
  return rank(grain) <= rank("day") ? latest(now, moment(today(context).days, 1)) : now;
}
const middle = ({ from, to }: Span) => add(from, diffSeconds(to, from) / 2);
/**
 * The middle of the part of a mark that can be said. Winter begins in the December before the year it is
 * named for. Once that year has begun it stands in it, as every winter does that is over.
 */
function seat(grain: Grain, i: number, open: Span): DiscTime {
  const at = middle(open);
  if (grain !== "season") return at;
  const year = moment(daysFromCivil(Math.floor(i / 4), 1, 1), 0);
  return compare(at, year) < 0 && compare(year, open.to) < 0 ? middle({ from: year, to: open.to }) : at;
}

/** Where the disc stands for a date, lit no further than the date goes. What is no unit of its own is lit as far as one unit holds it all. */
export function standOf(disc: Disc, date: GivenDate): Stand {
  const span = spanIn(date);
  const until = present(disc, "day");
  const clock = precisionOf(date.from);
  const isInstant = !date.to && clock !== "hour" && date.from.hour !== undefined;
  const begun = compare(span.from, until) < 0 ? { ...span, to: earliest(span.to, until) } : { from: until, to: until };
  const season = markAt(disc, "season", begun.from);
  const { from, to } = spanOf(disc, "season", season);
  const isSeason = compare(from, span.from) === 0 && compare(to, span.to) === 0;
  const at = latest(toLocal(BIG_BANG, disc.context.zones.viewer), isInstant ? begun.from : seat(isSeason ? "season" : "day", season, begun));
  const said = GRAINS.findLast((grain) => {
    // This afternoon is only an hour long so far, and still an afternoon.
    if (isBlank({ at, said: null }, grain) || (date.to && rank(grain) > rank("part"))) return false;
    // "12–13 billion" are the same years as "about 12 billion", and still the looser thing to say.
    if (grain !== "far" && isBetween(date)) return false;
    const mark = spanOf(disc, grain, markAt(disc, grain, at));
    // Marks that count back from now move on with it, so what was said a while ago is a little off by now.
    const slack = yearOf(at) < 1 ? diffSeconds(mark.to, mark.from) / 10 : 0;
    return diffSeconds(mark.from, span.from) <= slack && diffSeconds(span.to, mark.to) <= slack;
  });
  return { at, said: said ?? null };
}

/** Where the disc stands for what has been said so far. It claims nothing for words that still wait for a place, nor for an end nobody gave. */
export function standing(disc: Disc, giving: Giving): Stand {
  const { timing, side, chosen, at, unplaced } = giving;
  const unlit = (date: GivenDate): Stand => ({ ...standOf(disc, date), said: null });
  const date = current(giving);
  if (unplaced && at) return unlit(at);
  if (date && chosen) return unplaced ? unlit(date) : standOf(disc, date);
  const other = side === "end" ? timing.start : timing.end;
  if (!date && timing[side] !== "ongoing" && other && typeof other === "object") return unlit(other);
  return { at: disc.now, said: null };
}

/** The date it says, or null when nothing is lit. Only for after a finger: what is stored may say more than its marks do. */
export const dateAt = (disc: Disc, { at, said }: Stand): GivenDate | null => (said && dateOf(disc, said, markAt(disc, said, at)));

/** "The 1740s", "2009 or 2010". */
const NAMES_YEARS = /^(?:the )?\d{3,4}(?:'?s| or \d{4})$/i;
/** What a date in their own words was taken to cover, or null when the words or the lit disc show it already. */
export function toldOf(date: GivenDate, context: WhenContext): string | null {
  const words = covers(date, context.locale);
  // Words for hours name their day ("the night of June 14, 2009"), and longer ago than history the years would only look exact.
  if (words === null || NAMES_YEARS.test(date.said!) || date.from.hour !== undefined || date.from.year < -10_000) return null;
  const disc = discAt(context);
  const shown = dateAt(disc, standOf(disc, date));
  const [is, says] = [date, shown].map((one) => one && spanIn(one));
  return is && says && compare(is.from, says.from) === 0 && compare(is.to, says.to) === 0 ? null : words;
}

// --- what a finger does ---

export interface Limits {
  /** The other end of a stretch: an end is never before its beginning, whichever of the two is turned. */
  after?: GivenDate;
  before?: GivenDate;
  /** Something has to stay said, so the last of it is never let go of. */
  isNeeded?: boolean;
}
/** An end can be without a date. A moment only when it `canBeNow`: something on the line already was not just now. */
export function limitsOf({ timing: { start, end }, side }: Giving, canBeNow: boolean): Limits {
  if (end === null) return canBeNow ? {} : { isNeeded: true };
  if (side === "end") return typeof start === "object" ? { after: start } : {};
  return typeof end === "object" ? { before: end } : {};
}

/** How far a ring can be turned either way. */
export function stops(disc: Disc, grain: Grain, { after, before }: Limits): Span {
  const soft = (date: GivenDate) => (date.about ? AROUND_SECONDS[precisionOf(date.from)] : 0);
  const least = rank(grain) > rank("year") ? FIRST_DAY : toLocal(BIG_BANG, disc.context.zones.viewer);
  const most = present(disc, grain);
  return {
    from: after ? latest(least, add(spanIn(after).from, -soft(after))) : least,
    to: before ? earliest(most, spanIn(before).to) : most,
  };
}

/** Whether it can be said: it has been, it is no month or day from before the year 1, and the ends of a stretch do not cross. */
function fits(disc: Disc, stand: Stand, { after, before }: Limits): boolean {
  const { context } = disc;
  const date = dateAt(disc, stand);
  if (!date) return true;
  if (isAhead(date, context) || (date.from.year < 1 && rank(stand.said) > rank("year"))) return false;
  const own = unclippedExtent(date, context.zones);
  return (!after || compare(own.to, unclippedExtent(after, context.zones).softFrom) > 0) &&
    (!before || compare(own.softFrom, unclippedExtent(before, context.zones).to) < 0);
}

/** A ring in the hand: which engraving was touched, and where all of it stood before. */
export interface Turn {
  readonly grain: Grain;
  readonly from: Stand;
}
/**
 * What was said more finely on other rings stays said. On one ring the engraving that was touched counts:
 * a tap on a season means that season, and a turn by its name turns the months.
 */
export function take(stand: Stand, touched: Grain, isTap = false): Turn {
  const ring: readonly Grain[] = RINGS.find((grains) => (grains as readonly Grain[]).includes(touched))!;
  const finest = ring.at(-1)!;
  return { grain: rank(stand.said) > rank(finest) && finest !== "hour" && !isTap ? finest : touched, from: stand };
}

/**
 * Where the disc rests once the ring in hand stands at mark `i`, or null where nothing can be. What was
 * said more finely goes along: March 3 stays March 3 in another year. The 31st becomes the last of a
 * shorter month, and is the 31st again further on. Where that has not come yet, only the mark is said.
 */
export function restAt(disc: Disc, { grain, from }: Turn, i: number, limits: Limits): Stand | null {
  const { length } = disc.far;
  if ((grain === "far" && (i < 0 || i >= length)) || (grain === "year" && i <= -disc.deep.length)) return null;
  if (rank(from.said) > rank(grain)) {
    const at = carry(disc, grain, i, from.at);
    if (at && fits(disc, { at, said: from.said }, limits)) return { at, said: from.said };
  }
  const mark = spanOf(disc, grain, i);
  const ends = stops(disc, grain, limits);
  const open = { from: latest(mark.from, ends.from), to: earliest(mark.to, ends.to) };
  // On the stroke of an hour that hour has begun, so no length is still a place. But a mark that ends where
  // a stretch begins has none in it.
  if (compare(open.from, open.to) > 0 || compare(mark.to, open.from) <= 0) return null;
  const stand: Stand = { at: seat(grain, i, open), said: grain };
  return fits(disc, stand, limits) ? stand : null;
}

/** The same time of the same day, with its coarser part turned to mark `i`. */
function carry(disc: Disc, grain: Grain, i: number, at: DiscTime): DiscTime | null {
  let { year, month } = civilFromDays(at.day);
  const { day } = civilFromDays(at.day);
  if (year < 1) return null;
  if (grain === "far") {
    const { first, last, count } = disc.far[i];
    if (count !== undefined) return null;
    const length = last - first === 9 ? 10 : 100;
    year = Math.max(1, last - length + 1 + (year % length));
  } else if (grain === "year") {
    if (i < 1) return null;
    year = i;
  } else if (grain === "month") {
    year = Math.floor(i / 12);
    month = i - year * 12 + 1;
  } else if (grain === "day") return moment(i, at.sec);
  else return null;
  return moment(daysFromCivil(year, month, Math.min(day, daysInMonth(year, month))), at.sec);
}

/**
 * The mark engraved like mark `i` at another time. The finer rings run by while a coarser one turns to
 * where it was sent: "Mar" touched then is March of the year that was tapped, and not of one on the way.
 */
export function alikeAt(disc: Disc, grain: Grain, i: number, at: DiscTime): number {
  const { year, month } = civilFromDays(at.day);
  const within = (count: number) => i - Math.floor(i / count) * count;
  switch (grain) {
    case "far": case "year": return i;
    case "season": return year * 4 + within(4);
    case "month": return year * 12 + within(12);
    case "day": return daysFromCivil(year, month, Math.min(civilFromDays(i).day, daysInMonth(year, month)));
    case "part": return at.day * 4 + within(4);
    case "hour": return at.day * 24 + within(24);
    case "minute": return at.day * 1440 + within(1440);
  }
}

const LOOSER: Record<Grain, Grain | null> = { far: null, year: "far", season: "year", month: "year", day: "month", part: "day", hour: "part", minute: "hour" };
/** The same, or the next looser thing that fits: 2 AM on June 14 is in the night of June 13, and an end on June 14 cannot be June 13. */
const fitting = (disc: Disc, stand: Stand, limits: Limits): Stand | null => (fits(disc, stand, limits) ? stand : loosen(disc, stand, limits));
/** Lets go of the finest thing said, or null where that is all there is and something has to stay said. */
export function loosen(disc: Disc, { at, said }: Stand, limits: Limits): Stand | null {
  const looser = said && LOOSER[said];
  return looser || !limits.isNeeded ? fitting(disc, { at, said: looser }, limits) : null;
}

/** A tap turns the ring to that mark. On the mark it stands at, it says just that much, and once more it lets go of it. */
export function tapped(disc: Disc, stand: Stand, grain: Grain, i: number, limits: Limits): Stand | null {
  if (isBlank(stand, grain)) return null;
  if (i !== markAt(disc, grain, stand.at) || !isLit(stand, grain)) return restAt(disc, i === markAt(disc, grain, stand.at) ? { grain, from: { ...stand, said: null } } : take(stand, grain, true), i, limits);
  return stand.said === grain ? loosen(disc, stand, limits) : fitting(disc, { ...stand, said: grain }, limits);
}
