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
import { civilFromDays, daysFromCivil, daysInMonth, inYears, isAhead, PART_NAMES, PARTS, seasonOf, SEASONS, today, type Season, type WhenContext } from "./build";
import { current, type Giving } from "./giving";
import { dayStep, decade, hourStep, minuteStep, monthStep, partStep, seasonStep, yearStep } from "./steps";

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

/** Years that stand under one mark. `count` is for those counted back from now. */
interface Years {
  first: number;
  last: number;
  count?: number;
  next?: number;
}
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

const BEGINS = civilFromDays(BIG_BANG.day).year;

/** Oldest first. The 60 of the outer ring holds all that the inner one's 60 to 69 do, and 66 is what rounds to it. */
function deepYears(figures: 1 | 2, year: number): Years[] {
  const counts: number[] = [];
  for (let k = 3; k <= 9; k++) for (let m = 10; m < 100; m += figures === 1 ? 10 : 1) counts.push(m * 10 ** (k - 1));
  counts.push(...(figures === 1 ? [10e9, 12e9, 13e9] : [10e9, 11e9, 12e9, 13e9, 13.8e9]));
  const size = (count: number) => 10 ** Math.floor(Math.log10(count) + 1e-9);
  // Halfway to the inner ring's mark before it, which is closer below a power of ten.
  const edge = (count: number) => count - size(count) / (count === size(count) ? 200 : 20);
  const marks = counts.flatMap((count, i): Years[] => {
    const next = counts[i + 1];
    const near = Math.max(year, Math.round(edge(count)));
    const first = next === undefined ? BEGINS : year - Math.round(edge(next)) + 1;
    return first <= year - near ? [{ first, last: year - near, count, next: next ?? 13.8e9 }] : [];
  });
  return marks.reverse();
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
      if (last - first === 9) return decade(first).date;
      return inYears(first, last - first + 1, first === 1 ? "the first century" : `the ${first}s`);
    }
    case "year": {
      if (i >= 1) return yearStep(i, context).date;
      const { first, last, count } = deepAt(disc, i);
      return inYears(first, last - first + 1, `about ${large(count!)} years ago`);
    }
    case "season": {
      const [year, season] = [day(4), (Object.keys(SEASONS) as Season[])[i - day(4) * 4]];
      // "Winter 2027" would read as still to come while it is December 2026.
      return year > today(context).year ? seasonOf(season, year, `${season} ${year - 1}–${String(year).slice(-2)}`) : seasonStep(year, season).date;
    }
    case "month": return monthStep(day(12), i - day(12) * 12 + 1, context).date;
    case "day": return dayStep(i, context).date;
    case "part": return partStep(day(4), PART_NAMES[i - day(4) * 4], context).date;
    case "hour": return hourStep(day(24), i - day(24) * 24 + PARTS.morning[0], context).date;
    case "minute": {
      const hour = Math.floor((i - day(1440) * 1440) / 60) + PARTS.morning[0];
      return minuteStep(day(1440) + Math.floor(hour / 24), hour % 24, i - Math.floor(i / 60) * 60, context).date;
    }
  }
}

const large = (count: number) => (count < MILLION ? grouped.format(count) : bigNumber(count));
/** "60–70 million", "900,000 to 1 million". */
function fromTo(count: number, next: number): string {
  const [[one, unit = ""], [two, other = ""]] = [large(count).split(" "), large(next).split(" ")];
  return unit === other ? `${one}–${two}${unit && ` ${unit}`}` : `${large(count)} to ${large(next)}`;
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
    case "day": return { text: String(civilFromDays(i).day), small: written("weekday", i * DAY, locale) };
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

/** Where the disc stands for a date, lit no further than the date goes. What is no unit of its own is lit as far as one unit holds it all. */
export function standOf(disc: Disc, date: GivenDate): Stand {
  const span = spanIn(date);
  const until = present(disc, "day");
  const clock = precisionOf(date.from);
  const isInstant = !date.to && clock !== "hour" && date.from.hour !== undefined;
  const begun = compare(span.from, until) < 0 ? { ...span, to: earliest(span.to, until) } : { from: until, to: until };
  const at = latest(toLocal(BIG_BANG, disc.context.zones.viewer), isInstant ? begun.from : middle(begun));
  const said = GRAINS.findLast((grain) => {
    // This afternoon is only an hour long so far, and still an afternoon.
    if (isBlank({ at, said: null }, grain) || (date.to && rank(grain) > rank("part"))) return false;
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

// --- what a finger does ---

/** The other end of a stretch: an end is never before its beginning, whichever of the two is turned. */
export interface Limits {
  after?: GivenDate;
  before?: GivenDate;
}
export function limitsOf({ timing: { start, end }, side }: Giving): Limits {
  if (side === "end") return typeof start === "object" ? { after: start } : {};
  return end !== null && typeof end === "object" ? { before: end } : {};
}

/** How far a ring can be turned either way. */
export function stops(disc: Disc, grain: Grain, { after, before }: Limits): Span {
  const soft = (date: GivenDate) => (date.about ? AROUND_SECONDS[precisionOf(date.from)] : 0);
  const least = toLocal(BIG_BANG, disc.context.zones.viewer);
  const most = present(disc, grain);
  return {
    from: after ? latest(least, add(spanIn(after).from, -soft(after))) : least,
    to: before ? earliest(most, spanIn(before).to) : most,
  };
}

function fits(date: GivenDate, { context }: Disc, { after, before }: Limits): boolean {
  if (isAhead(date, context)) return false;
  const own = unclippedExtent(date, context.zones);
  return (!after || compare(own.to, unclippedExtent(after, context.zones).softFrom) > 0) &&
    (!before || compare(own.softFrom, unclippedExtent(before, context.zones).to) < 0);
}

/** A ring in the hand: which engraving was touched, and where all of it stood before. */
export interface Turn {
  readonly grain: Grain;
  readonly from: Stand;
}
/** What was said more finely on other rings stays said. On one ring the engraving that was touched counts. */
export function take(stand: Stand, touched: Grain): Turn {
  const ring: readonly Grain[] = RINGS.find((grains) => (grains as readonly Grain[]).includes(touched))!;
  const finest = ring.at(-1)!;
  return { grain: rank(stand.said) > rank(finest) && finest !== "hour" ? finest : touched, from: stand };
}

/**
 * Where the disc rests once the ring in hand stands at mark `i`, or null where nothing can be. What was
 * said more finely goes along: March 3 stays March 3 in another year. The 31st becomes the last of a
 * shorter month, and is the 31st again further on. Where that has not come yet, only the mark is said.
 */
export function restAt(disc: Disc, { grain, from }: Turn, i: number, limits: Limits): Stand | null {
  const { length } = disc.far;
  if ((grain === "far" && (i < 0 || i >= length)) || (grain === "year" && i <= -disc.deep.length)) return null;
  const allowed = (stand: Stand) => fits(dateAt(disc, stand)!, disc, limits);
  if (rank(from.said) > rank(grain)) {
    const at = carry(disc, grain, i, from.at);
    if (at && allowed({ at, said: from.said })) return { at, said: from.said };
  }
  const mark = spanOf(disc, grain, i);
  const ends = stops(disc, grain, limits);
  const open = { from: latest(mark.from, ends.from), to: earliest(mark.to, ends.to) };
  // On the stroke of an hour that hour has begun, so no length is still a place. `fits` tells.
  if (compare(open.from, open.to) > 0) return null;
  const stand: Stand = { at: middle(open), said: grain };
  return allowed(stand) ? stand : null;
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

const LOOSER: Record<Grain, Grain | null> = { far: null, year: "far", season: "year", month: "year", day: "month", part: "day", hour: "part", minute: "hour" };
/** Lets go of the finest thing said. */
export const loosen = ({ at, said }: Stand): Stand => ({ at, said: said && LOOSER[said] });

/** A tap turns the ring to that mark. On the mark it stands at, it says just that much, and once more it lets go of it. */
export function tapped(disc: Disc, stand: Stand, grain: Grain, i: number, limits: Limits): Stand | null {
  if (isBlank(stand, grain)) return null;
  if (i !== markAt(disc, grain, stand.at) || !isLit(stand, grain)) return restAt(disc, i === markAt(disc, grain, stand.at) ? { grain, from: { ...stand, said: null } } : take(stand, grain), i, limits);
  return stand.said === grain ? loosen(stand) : { ...stand, said: grain };
}
