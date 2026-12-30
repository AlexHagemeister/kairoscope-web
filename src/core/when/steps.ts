// Giving a date by tapping, one step at a time, from a decade down to an hour. Every step is an
// answer already: the person stops where their memory does.

import { formatGiven, precisionOf, unclippedExtent, yearAlone, yearLabel, type GivenDate } from "../time";
import { clockTickLabel, monthTickLabel } from "../time/labels";
import {
  clock, compare, dayOf, daysFromCivil, daysInMonth, inYears, isAhead, isDeep, justNow, PART_NAMES, PARTS, partOf, plain, seasonOf, SEASONS, today,
  type Part, type Season, type WhenContext,
} from "./build";

export interface Step {
  label: string;
  /** What a voice says for it. */
  spoken: string;
  date: GivenDate;
}
/** What to offer next, in rows that belong together. `columns` is how they stand best. */
export interface Offer {
  kind: "recent" | "decades" | "years" | "seasons" | "months" | "days" | "parts" | "hours" | "minutes";
  steps: Step[];
  columns: number;
  /** Days stand under their weekdays, since people remember that it was a Saturday. */
  weekdays?: string[];
  /** Places left empty before the first one. */
  skip?: number;
}

type Level =
  | { at: "decade"; year: number }
  | { at: "year"; year: number }
  | { at: "season"; year: number; season: Season }
  | { at: "month"; year: number; month: number }
  | { at: "day"; days: number }
  | { at: "part"; days: number; part: Part }
  | { at: "hour"; days: number; hour: number }
  | { at: "minute"; days: number; hour: number; minute: number }
  | { at: "other" };

/** Which step a date stands on, however it was given. */
function levelOf({ from, to, said }: GivenDate): Level {
  if (isDeep(from.year)) return { at: "other" };
  if (to) {
    const years = precisionOf(from) === "year" && precisionOf(to) === "year";
    if (years) return from.year > 0 && from.year % 10 === 0 && to.year === from.year + 9 ? { at: "decade", year: from.year } : { at: "other" };
    if (precisionOf(from) === "month" && precisionOf(to) === "month") {
      const season = (Object.keys(SEASONS) as Season[]).find((name) => {
        const is = seasonOf(name, to.year, "");
        return is.from.year === from.year && is.from.month === from.month && is.to!.month === to.month;
      });
      return season ? { at: "season", year: to.year, season } : { at: "other" };
    }
    if (precisionOf(from) === "hour" && precisionOf(to) === "hour") {
      const days = daysFromCivil(from.year, from.month!, from.day!);
      const last = (daysFromCivil(to.year, to.month!, to.day!) - days) * 24 + to.hour!;
      // Nights saved before December 28, 2026 end an hour sooner, and one said while it was under way ends there.
      // Those keep words, the step's own or the person's, and "between 5 and 7 PM" has none. Tonight begins with the evening.
      const part = PART_NAMES.find((name) => PARTS[name][0] === from.hour &&
        (PARTS[name][1] === last || (name === "night" && last === 27) ||
          (PARTS[name][1] > last && said !== undefined && !(name === "evening" && said.startsWith("the night of ")))));
      if (part) return { at: "part", days, part };
    }
    return { at: "other" };
  }
  const { year, month, day, hour, minute } = from;
  if (month === undefined) return { at: "year", year };
  if (day === undefined) return { at: "month", year, month };
  const days = daysFromCivil(year, month, day);
  if (hour === undefined) return { at: "day", days };
  return minute === undefined ? { at: "hour", days, hour } : { at: "minute", days, hour, minute };
}

export const decade = (year: number): Step => {
  const first = Math.floor(year / 10) * 10;
  // "The 1800s" are the hundred years, but "the 2000s" are the ten.
  const said = first % 100 === 0 && first !== 2000 ? `between ${first} and ${first + 9}` : `the ${first}s`;
  return { label: `${first}s`, spoken: said, date: inYears(first, 10, said) };
};

/** Makes a step whose date reads as it is written, such as "June 2009". */
function step(label: string, date: GivenDate, { locale }: WhenContext): Step {
  return { label, spoken: formatGiven(date, locale), date };
}

export const yearStep = (year: number, context: WhenContext) => step(yearLabel(year), plain({ year }), context);
export const monthStep = (year: number, month: number, context: WhenContext) =>
  step(monthTickLabel({ day: daysFromCivil(year, month, 1), sec: 0 }, context.locale), plain({ year, month }), context);
export const dayStep = (days: number, context: WhenContext) => step(String(dayOf(days).day), plain(dayOf(days)), context);

/** "the evening of June 14, 2009". The words are the step's own name, so they are what was picked. */
export function partStep(days: number, part: Part, context: WhenContext): Step {
  const said = `the ${part} of ${formatGiven(plain(dayOf(days)), context.locale)}`;
  return { label: part, spoken: said, date: partOf(days, part, said, context) };
}
export function hourStep(days: number, hour: number, context: WhenContext): Step {
  const local = { day: days + Math.floor(hour / 24), sec: (hour % 24) * 3600 };
  return step(clockTickLabel(local, 3600, context.locale), plain(clock(days, hour, undefined, context)), context);
}
export function minuteStep(days: number, hour: number, minute: number, context: WhenContext): Step {
  const local = { day: days, sec: hour * 3600 + minute * 60 };
  return step(clockTickLabel(local, 60, context.locale), plain(clock(days, hour, minute, context)), context);
}
export const seasonStep = (year: number, season: Season): Step =>
  ({ label: season, spoken: `${season} ${yearAlone(year)}`, date: seasonOf(season, year, `${season} ${yearAlone(year)}`) });

const count = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
/** How many decades stand on one page. */
const DECADES = 8;

/**
 * What to offer after `date`, or to begin with when it is null. `page` goes further back through the
 * decades. `after` is when a stretch began, so that its end is looked for from there.
 */
export function offers(date: GivenDate | null, context: WhenContext, { page = 0, after }: { page?: number; after?: GivenDate } = {}): Offer[] {
  const { year, days } = today(context);
  const starts = after && unclippedExtent(after, context.zones).softFrom;
  const fits = ({ date: offered }: Step) =>
    !isAhead(offered, context) && (!starts || compare(unclippedExtent(offered, context.zones).to, starts) > 0);
  const offer = (kind: Offer["kind"], columns: number, steps: Step[]): Offer[] => {
    const left = steps.filter(fits);
    return left.length > 0 ? [{ kind, columns, steps: left }] : [];
  };

  const level: Level | null = date && levelOf(date);
  if (!level) {
    const recent: Step[] = [
      { label: "just now", spoken: "just now", date: justNow(context) },
      { label: "today", spoken: "today", date: plain(dayOf(days)) },
      { label: "yesterday", spoken: "yesterday", date: plain(dayOf(days - 1)) },
    ];
    const newest = Math.floor(year / 10) * 10 - page * DECADES * 10;
    const decades = count(0, DECADES - 1).map((i) => decade(newest - i * 10));
    // An end is usually within some years of its start, so those come first.
    const near = after && after.from.year > 0 ? count(after.from.year, after.from.year + 7).map((y) => yearStep(y, context)) : [];
    const past = after && after.from.year > 0 ? decades.filter(({ date: { to } }) => to!.year > after.from.year + 7) : decades;
    return [...(page === 0 ? offer("recent", 3, recent) : []), ...offer("years", 4, near), ...offer("decades", 4, past)];
  }
  switch (level.at) {
    case "decade":
      return offer("years", 5, count(level.year, level.year + 9).map((y) => yearStep(y, context)));
    case "year":
      return [
        ...offer("seasons", 4, (Object.keys(SEASONS) as Season[]).map((season) => seasonStep(level.year, season))),
        ...offer("months", 4, count(1, 12).map((month) => monthStep(level.year, month, context))),
      ];
    case "season": {
      const [first, last] = SEASONS[level.season];
      const months = count(first, last).map((m) => (m < 1 ? monthStep(level.year - 1, 12, context) : monthStep(level.year, m, context)));
      return offer("months", 3, months);
    }
    case "month": {
      const first = daysFromCivil(level.year, level.month, 1);
      const days = offer("days", 7, count(first, first + daysInMonth(level.year, level.month) - 1).map((d) => dayStep(d, context)));
      // 1970 began on a Thursday.
      const weekday = (day: number) => (((day + 4) % 7) + 7) % 7;
      const begins = context.weekStart ?? 0;
      const letters = new Intl.DateTimeFormat(context.locale, { weekday: "narrow", timeZone: "UTC" });
      const weekdays = count(0, 6).map((i) => letters.format((3 + begins + i) * 86_400_000));
      return days.map((one) => {
        const { year, month, day } = one.steps[0].date.from;
        return { ...one, weekdays, skip: (weekday(daysFromCivil(year, month!, day!)) - begins + 7) % 7 };
      });
    }
    case "day":
      return offer("parts", 4, PART_NAMES.map((part) => partStep(level.days, part, context)));
    case "part": {
      const [first, last] = PARTS[level.part];
      return offer("hours", 4, count(first, last).map((hour) => hourStep(level.days, hour, context)));
    }
    case "hour":
      return offer("minutes", 4, [0, 15, 30, 45].map((minute) => minuteStep(level.days, level.hour, minute, context)));
    default:
      return [];
  }
}

/** The steps that lead to `date`, itself included, so that any of them can be gone back to. */
export function trail(date: GivenDate, context: WhenContext): Step[] {
  const level = levelOf(date);
  const itself = (label: string): Step => ({ label, spoken: formatGiven(date, context.locale), date });
  const overYear = (year: number) => (year > 0 ? [decade(year)] : []);
  const toYear = (year: number) => [...overYear(year), yearStep(year, context)];
  const toDay = (days: number) => {
    const { year, month } = dayOf(days);
    return [...toYear(year), monthStep(year, month!, context), dayStep(days, context)];
  };
  const partFor = (days: number, hour: number): Step[] => {
    // The small hours belong to the night before.
    const [day, h] = hour < PARTS.morning[0] ? [days - 1, hour + 24] : [days, hour];
    const part = PART_NAMES.find((name) => h >= PARTS[name][0] && h <= PARTS[name][1])!;
    return [...toDay(day), partStep(day, part, context)];
  };
  switch (level.at) {
    case "decade":
      return [itself(decade(level.year).label)];
    case "year":
      return [...overYear(level.year), itself(yearStep(level.year, context).label)];
    case "season":
      return [...toYear(level.year), itself(level.season)];
    case "month":
      return [...toYear(level.year), itself(monthStep(level.year, level.month, context).label)];
    case "day":
      return [...toDay(level.days).slice(0, -1), itself(dayStep(level.days, context).label)];
    case "part":
      return [...toDay(level.days), itself(level.part)];
    case "hour":
      return [...partFor(level.days, level.hour), itself(hourStep(level.days, level.hour, context).label)];
    case "minute":
      return [
        ...partFor(level.days, level.hour), hourStep(level.days, level.hour, context),
        itself(minuteStep(level.days, level.hour, level.minute, context).label),
      ];
    default:
      return [itself(formatGiven(date, context.locale))];
  }
}

/** Whether "around" would add anything to it: a date that is one calendar unit, and not a stretch. */
export const canBeAround = ({ to, said, from }: GivenDate) => to === undefined && said === undefined && from.minute === undefined;
