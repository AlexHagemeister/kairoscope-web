/**
 * Time, from a millisecond to the Big Bang. Every conversion, comparison, tick, and label in
 * Kairoscope goes through this module, and a native app reuses it or rebuilds it from this note.
 *
 * THE MOMENT. An exact instant is `{ day, sec }`: whole days since 1970-01-01 UTC, and seconds
 * into that day, always in [0, 86400).
 *
 * Why two numbers: one double cannot hold both ends of the line. Seconds since 1970 as a double
 * has steps of 64 seconds at the Big Bang, and JavaScript's Date stops 273,000 years from 1970.
 * Split this way, the Big Bang is day -5.04 trillion, an exact integer, and the seconds keep
 * better than nanosecond steps at any depth. Subtract before converting: the screen only ever
 * needs the distance from the middle of the view, and that is a small number.
 *
 * THE CALENDAR is Gregorian, run backwards past its adoption (proleptic), in integer math. Years
 * are astronomical in code, so 0 is 1 BC and -999 is 1000 BC. A date before 1582 that a source
 * quotes is usually Julian: store only its year, or convert it and say so. There are no leap
 * seconds, as on every phone.
 *
 * ZONES are passed in (`Zones`), so nothing here knows their rules or whose phone it is.
 * `intl-zones.ts` is the adapter for JavaScript, and is imported on its own.
 *
 * WHAT A PERSON GAVE is a `GivenDate`, stored as it is. "June 2009" has a year and a month and no
 * day. A field that was not given is absent and is never filled in, by the database, the screen,
 * or this module. How exact a date is follows from its finest field. A range holds both ends,
 * inclusive. "Around" is a flag. A date with no clock time floats: it is that date wherever you
 * are. A clock time belongs to its offset, or else its named zone, or else the viewer's.
 *
 * WHERE IT FALLS is an `Extent`, worked out from the given date and now, never stored. Loose dates
 * are wide stretches, and they stay wide however far you zoom in. Its middle is only for placing
 * and sorting. No extent passes now, because only the past is drawn.
 *
 * THE RULER (`ticks`) is a pure function of a view and a zone.
 */
export { add, compare, diffSeconds, earliest, fromUnixMs, latest, moment, toUnixMs, type Moment } from "./moment";
export { civilFromDays, daysFromCivil, daysInMonth, type CivilDate, type LocalTime } from "./civil";
export { fixedZone, toLocal, toMoment, UTC, type Zone, type Zones } from "./zone";
export {
  givenAt, MAX_SAID_LENGTH, MAX_YEAR, parseGivenDate, precisionOf,
  type DateProblem, type GivenDate, type Parsed, type PartialDate, type Precision,
} from "./given-date";
export { AROUND_SECONDS, extent, middle, spanExtent, type Extent, type SpanExtent, type Stretch } from "./extent";
export {
  checkNewEntry, isSpan, parseTiming, SERVER_SLACK_SECONDS,
  type EntryTiming, type NewEntryProblem, type TimingProblem,
} from "./entry-timing";
export { caption, formatGiven, yearLabel } from "./labels";
export {
  BIG_BANG, BIG_BANG_UNCERTAINTY_YEARS, BIG_BANG_YEARS_AGO, tickReach, ticks,
  type Ruler, type Tick, type View,
} from "./ticks";
