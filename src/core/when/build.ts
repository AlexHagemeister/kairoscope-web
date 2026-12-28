// Small builders shared by the ways of giving a date. Each makes a GivenDate that holds what the
// person meant and nothing finer.

import {
  civilFromDays, compare, daysFromCivil, daysInMonth, givenAt, toLocal, unclippedExtent,
  type EntryTiming, type GivenDate, type Moment, type PartialDate, type Zones,
} from "../time";

/** What giving a date depends on: whose clock, and which language's habits. */
export interface WhenContext {
  now: Moment;
  zones: Zones;
  /** The device's zone name, kept with a clock time of the last few days. */
  tz?: string;
  locale: string;
  /** 6/7 is the 6th of July. */
  dayFirst?: boolean;
  /** The first day of the week: 0 is Sunday. */
  weekStart?: number;
  /** What is on the person's line already, so that "in college" can mean something. */
  known?: readonly { readonly name: string; readonly timing: EntryTiming }[];
}

export interface Today {
  year: number;
  month: number;
  day: number;
  /** Days since 1970 by the wall calendar. */
  days: number;
  hour: number;
}

export function today({ now, zones }: WhenContext): Today {
  const local = toLocal(now, zones.viewer);
  return { ...civilFromDays(local.day), days: local.day, hour: Math.floor(local.sec / 3600) };
}

export const plain = (from: PartialDate, said?: string): GivenDate => ({ v: 1, from, about: false, ...(said && { said }) });
export const range = (from: PartialDate, to: PartialDate, said?: string): GivenDate => ({ v: 1, from, to, about: false, ...(said && { said }) });

export const justNow = ({ now, zones, tz }: WhenContext): GivenDate => givenAt(now, "minute", zones.viewer, tz);
export const dayOf = (days: number): PartialDate => ({ ...civilFromDays(days) });

/** So long ago that months, days, and single years say nothing. */
export const isDeep = (year: number) => year <= -10_000;

/** The parts of a day, as hours that are in them. Night runs past midnight, up to morning: every hour is in one. */
export const PARTS = { morning: [5, 11], afternoon: [12, 16], evening: [17, 20], night: [21, 28] } as const;
export type Part = keyof typeof PARTS;
export const PART_NAMES = Object.keys(PARTS) as Part[];

/** Months a season runs, in the north. Month 0 is the December before. */
export const SEASONS = { winter: [0, 2], spring: [3, 5], summer: [6, 8], autumn: [9, 11] } as const;
export type Season = keyof typeof SEASONS;

export function seasonOf(season: Season, year: number, said: string): GivenDate {
  const [first, last] = SEASONS[season];
  const from = first < 1 ? { year: year - 1, month: 12 } : { year, month: first };
  return range(from, { year, month: last }, said);
}

/** A clock time in the last week was on this phone's clock. An older one could have been anywhere, so it says nothing. */
const HERE_DAYS = 7;

export const isHere = (days: number, context: WhenContext) => Math.abs(today(context).days - days) <= HERE_DAYS;

export function clock(days: number, hour: number, minute: number | undefined, context: WhenContext): PartialDate {
  const over = Math.floor(hour / 24);
  const at: PartialDate = { ...civilFromDays(days + over), hour: hour - over * 24, ...(minute !== undefined && { minute }) };
  if (context.tz && isHere(days, context)) at.tz = context.tz;
  return at;
}

/** Hours of a day, counted on past midnight. While they are under way they go on until now, since the rest has not happened. */
export function hoursOf(days: number, first: number, last: number, said: string, context: WhenContext): GivenDate {
  const now = today(context);
  const hour = now.hour + 24 * (now.days - days);
  return range(clock(days, first, undefined, context), clock(days, hour >= first && hour < last ? hour : last, undefined, context), said);
}
export const partOf = (days: number, part: Part, said: string, context: WhenContext) => hoursOf(days, PARTS[part][0], PARTS[part][1], said, context);

/** Whether all of it is still to come. "Around" counts in its favor, as it does when saving. */
export const isAhead = (date: GivenDate, { now, zones }: WhenContext) => compare(unclippedExtent(date, zones).softFrom, now) > 0;

export const inYears = (year: number, count: number, said?: string): GivenDate => range({ year }, { year: year + count - 1 }, said);

export function monthsBack(year: number, month: number, back: number): { year: number; month: number } {
  const all = year * 12 + (month - 1) - back;
  return { year: Math.floor(all / 12), month: all - Math.floor(all / 12) * 12 + 1 };
}

export const isRealDay = (year: number, month: number, day: number) => month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
export { civilFromDays, compare, daysFromCivil, daysInMonth };
