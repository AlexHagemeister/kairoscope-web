// Every time the screen writes out: tick labels, the caption under the wordmark, and dates as given.
//
// Month names, weekdays, and clock times come from Intl in the viewer's own style, as in the
// prototype. Intl only takes dates that Date can hold, so it is given the matching day in the
// 1970s to 2360s (dayInDateRange) and the year is written here.
//
// The caller names the locale, so nothing here reads the machine's own. The same locale can still
// read differently on two devices ("Sun 27", "27 Sun"): each carries its own language data.

import { civilFromDays, dayInDateRange, type LocalTime } from "./civil";
import { bigNumber, bigNumberStep, grouped, MILLION, YEAR_SECONDS, yearsOnTick, type Form } from "./numbers";
import { atTheBigBang, countsFromBigBang, sinceCaption } from "./since";
import { FIELDS, localBounds, precisionOf, type GivenDate, type PartialDate, type Precision } from "./given-date";
import { wholeMs, type Moment } from "./moment";
import { toLocal, type Zone } from "./zone";

// --- years ---

/** An astronomical year as people write it: 2009, 1000 BC, 10,000 BC. */
export function yearLabel(year: number): string {
  const count = year > 0 ? year : 1 - year;
  const digits = count < 10_000 ? String(count) : grouped.format(count);
  return year > 0 ? digits : `${digits} BC`;
}

const yearsAgo = (count: number) => `${bigNumber(count)} years ago`;
const inYears = (count: number) => `in ${bigNumber(count)} years`;

/**
 * Labels the tick `index` steps of `step` years from year 0, which is `year`. From a million years on
 * it is only the number, because two have to fit: "66 million", "65,999,900". Only the widest view has
 * the room to say "10 billion years ago". `every` is how many ticks there are to a label.
 */
export function yearTickLabel(index: number, step: number, year: number, form: Form, every: number): string {
  const deep = step >= MILLION;
  // Year 0 sits within 2 px of the dot at any zoom that labels these ticks.
  if (deep && index === 0) return "now";
  const count = deep ? Math.abs(index) * step : year > 0 ? year : 1 - year;
  if (count < MILLION) return yearLabel(year);
  const ahead = deep ? index > 0 : year > 0;
  if (step === 1e10) return ahead ? inYears(count) : yearsAgo(count);
  const number = yearsOnTick(count, step * every, form);
  return ahead && form === "full" ? `in ${number}` : number;
}

/**
 * How wide a tick's label is, in px, from measuring Jost at 15 px. Digits are measured one by one,
 * because a long number adds up what is off. Words come within a few px.
 */
export function labelWidth(text: string): number {
  let px = 0;
  for (const c of text) px += WIDTHS[c] ?? (c >= "a" && c <= "z" ? 7.6 : c >= "A" && c <= "Z" ? 9.5 : 8.4);
  return px;
}
const WIDTHS: Readonly<Record<string, number>> = {
  " ": 4.5, "\u202f": 4.5, ".": 4.3, ",": 4.4, ":": 4.5, "…": 13, i: 3.5, l: 3.2, m: 11.2, r: 4.8, s: 6, "0": 8.7, "1": 6.5, "4": 8.6, "7": 7.8, "8": 8,
};

// --- calendar and clock ---

type Options = Intl.DateTimeFormatOptions;
const formats = new Map<string, Intl.DateTimeFormat>();

function formatFor(options: Options, locale: string): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { ...options, calendar: "gregory", timeZone: "UTC" });
    formats.set(key, format);
  }
  return format;
}

const DAY_MS = 86_400_000;

/** Writes a day and a time of day in ms. A year, when asked for, is written by yearLabel. */
function write(day: number, ms: number, options: Options, locale: string, writeYear = yearLabel): string {
  const format = formatFor(options, locale);
  const stand = dayInDateRange(day) * DAY_MS + ms;
  if (!options.year) return format.format(stand);
  return format
    .formatToParts(stand)
    .map((part) => (part.type === "year" ? writeYear(civilFromDays(day).year) : part.value))
    .join("");
}

const CLOCK: Options = { hour: "numeric", minute: "2-digit" };
const CLOCK_SECONDS: Options = { ...CLOCK, second: "2-digit" };

/** Labels a tick finer than a month, by its tier's interval in seconds. */
export function clockTickLabel(local: LocalTime, interval: number, locale: string): string {
  // Ticks sit on whole milliseconds, so rounding only clears arithmetic noise.
  const ms = Math.round(local.sec * 1000);
  if (interval < 1) return `${((ms % 60_000) / 1000).toFixed(interval < 0.01 ? 3 : interval < 0.1 ? 2 : 1)}s`;
  if (interval < 60) return write(local.day, ms, CLOCK_SECONDS, locale);
  if (interval < 3600) return write(local.day, ms, CLOCK, locale);
  if (interval < 86400) return write(local.day, ms, { hour: "numeric" }, locale).toLowerCase().replace(/\s+/g, " ");
  if (interval < 604800) return write(local.day, ms, { weekday: "short", day: "numeric" }, locale);
  return write(local.day, ms, { month: "short", day: "numeric" }, locale);
}

export function monthTickLabel(local: LocalTime, locale: string): string {
  return write(local.day, 0, { month: "short" }, locale);
}

// --- the caption ---

/** Zoomed out further than the prototype went, a pixel is years wide. */
const YEARS_WIDE_PIXEL = 5 * YEAR_SECONDS;

/**
 * The moment at the center of the screen, as the caption writes it. It floors at whole seconds.
 * Past the prototype's widest zoom, a BC date, or one past the year 10,000, is rounded to about a
 * pixel, so the caption never names a day or a year that one pixel of travel would skip over.
 *
 * Zoomed in, the prototype's forms leave the year out, and any past reads as this year. Given `now`,
 * a moment in another year names it.
 *
 * Near the Big Bang it counts forward from there, as the ruler does. Anywhere else a million years
 * off or more it says "11.145 billion years ago" however close one looks, because nobody knows a day
 * or a year that long ago.
 */
export function caption(center: Moment, secPerPx: number, zone: Zone, locale: string, now?: Moment): string {
  if (atTheBigBang(center, secPerPx) || countsFromBigBang(center, secPerPx)) return sinceCaption(center, secPerPx);
  const local = toLocal(center, zone);
  const ms = wholeMs(local.sec);
  const { year } = civilFromDays(local.day);
  const years = year > 0 ? year : 1 - year;
  const pixel = 10 ** Math.floor(Math.log10(secPerPx / YEAR_SECONDS));
  const rounded = (step: number) => Math.max(step, Math.round(years / step) * step);
  const near = year > 0 && year < 10_000;
  if (years >= MILLION || (!near && rounded(pixel) >= MILLION)) {
    const count = rounded(Math.max(pixel, bigNumberStep(years)));
    return year > 0 ? inYears(count) : yearsAgo(count);
  }
  if (secPerPx < 20_000 && now && civilFromDays(toLocal(now, zone).day).year !== year) {
    const clock = secPerPx < 40 ? CLOCK_SECONDS : CLOCK;
    return write(local.day, ms, { year: "numeric", month: "short", day: "numeric", ...clock }, locale);
  }
  if (secPerPx < 40) return write(local.day, ms, { weekday: "long", ...CLOCK_SECONDS }, locale);
  if (secPerPx < 20_000) {
    return write(local.day, ms, { weekday: "short", month: "long", day: "numeric", ...CLOCK }, locale);
  }
  if (near || secPerPx < YEARS_WIDE_PIXEL) {
    return write(local.day, ms, { year: "numeric", month: "long", day: "numeric" }, locale);
  }
  return yearLabel(year > 0 ? rounded(pixel) : 1 - rounded(pixel));
}

// --- dates as given ---

const FIELD_OPTIONS: Record<Precision, Options> = {
  year: { year: "numeric" },
  month: { month: "long" },
  day: { day: "numeric" },
  hour: { hour: "numeric" },
  minute: { minute: "2-digit" },
  second: { second: "2-digit" },
  ms: { fractionalSecondDigits: 3 },
};

/** On the ruler a short year stands among others. By itself "126" could be anything. */
export const yearAlone = (year: number) => (year > 0 && year < 1000 ? `AD ${year}` : yearLabel(year));

function formatPartial(date: PartialDate, locale: string): string {
  const precision = precisionOf(date);
  if (precision === "year") {
    // Round deep years read as they are said. Curated history may count from year 0 or from 1 BC.
    const count = Math.round(-date.year / 10_000) * 10_000;
    const round = count >= MILLION && Math.abs(-date.year - count) <= 1 && count % bigNumberStep(count) === 0;
    return round ? yearsAgo(count) : yearAlone(date.year);
  }
  const options: Options = {};
  for (const field of FIELDS.slice(0, FIELDS.indexOf(precision) + 1)) Object.assign(options, FIELD_OPTIONS[field]);
  const { start } = localBounds(date);
  return write(start.day, Math.round(start.sec * 1000), options, locale, yearAlone);
}

/** The person's own words when there are any. Otherwise the date, exactly as precise as given. */
export function formatGiven(given: GivenDate, locale: string): string {
  if (given.said !== undefined) return given.said;
  const from = formatPartial(given.from, locale);
  const to = given.to ? formatPartial(given.to, locale) : from;
  return (given.about ? "around " : "") + (from === to ? from : `${from} to ${from.startsWith("AD ") ? to.replace(/^AD /, "") : to}`);
}
