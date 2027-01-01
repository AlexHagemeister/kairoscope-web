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
 * `intl-zones.ts` is the adapter for JavaScript, and is imported on its own. Two rules must match
 * everywhere, or the same entry lands in two places. A local time that comes twice (clocks go
 * back) is the first one, and a local time that never comes (clocks go forward) shifts later by
 * the gap, so 2:30 is 3:30. Before 1800 and outside Date's range a zone keeps its nearest offset,
 * odd seconds included.
 *
 * WHAT A PERSON GAVE is a `GivenDate`, stored as it is, as JSON:
 *
 *   { v: 1, from: PartialDate, to?: PartialDate, about: boolean, said?: string }
 *   PartialDate = { year, month?, day?, hour?, minute?, second?, ms?, tz?, offsetMin? }
 *
 * "June 2009" has a year and a month and no day. A field that was not given is absent and is
 * never filled in, by the database, the screen, or this module. How exact a date is follows from
 * its finest field. `to` makes a range that includes both ends. `about` is "around". `said` is the
 * person's own words. A date with no clock time floats: it is that date wherever you are. A clock
 * time belongs to its `offsetMin` (minutes east of UTC), or else its `tz` (IANA name), or else the
 * viewer's zone, which also stands in for a name the device does not know. `parseGivenDate` in
 * `given-date.ts` holds the limits, and refuses everything else.
 *
 * WHAT THE CURATED HISTORY GIVES can also be a `SinceDate`, in seconds after the Big Bang, because its
 * first moments are known far better that way than by how long ago they were. `since-date.ts` says
 * more. It is never stored for a person, and everything below treats it like any other date.
 *
 * AN ENTRY'S TIMING is `{ start, end }`. `start` is a given date or "unknown". `end` is null for an
 * event, and for a span it is a given date, "ongoing", or "unknown". One of the two must say where
 * it goes on the line, and "ongoing" does: it runs to now. `entry-timing.ts` holds the rules for
 * saving one, which never apply to reading one back.
 *
 * WHERE IT FALLS is an `Extent`, worked out from the given date and now, never stored. It runs
 * from the first instant of the date to the first instant after it. A clock time lasts its own
 * unit in real time (3 PM is an hour), even across a clock change. "Around" adds a soft margin on
 * each side (`AROUND_SECONDS`). Loose dates are wide stretches, and they stay wide however far you
 * zoom in. No extent passes now, because only the past is drawn, and none begins before the Big Bang.
 * `profileOf` in `layout/profile.ts` makes the shape that is drawn from it: which part of an entry is
 * solid, and where it fades.
 *
 * THE RULER (`ticks`) is a pure function of a view, a zone, and a locale. Near the Big Bang it and
 * the caption count forward from there instead of back from now (`since.ts` says why and where).
 */
export { add, compare, DAY_SECONDS, diffSeconds, earliest, fromUnixMs, latest, moment, toUnixMs, type Moment } from "./moment";
export { civilFromDays, daysFromCivil, daysInMonth, type CivilDate, type LocalTime } from "./civil";
export { fixedZone, toLocal, toMoment, UTC, type Zone, type Zones } from "./zone";
export {
  givenAt, MAX_OFFSET_MIN, MAX_SAID_LENGTH, MAX_YEAR, parseGivenDate, precisionOf,
  type DateProblem, type GivenDate, type Parsed, type PartialDate, type Precision,
} from "./given-date";
export { AROUND_SECONDS, extent, sinceTheBeginning, spanReach, unclippedExtent, type Extent, type Stretch } from "./extent";
export {
  checkNewEntry, hasPlace, isSpan, parseTiming, SERVER_SLACK_SECONDS,
  type EntryTiming, type NewEntryProblem, type TimingProblem,
} from "./entry-timing";
export { caption, formatGiven, yearAlone, yearLabel } from "./labels";
export { YEAR_SECONDS } from "./numbers";
export { atTheBigBang, BIG_BANG, BIG_BANG_YEARS_AGO, countsFromBigBang, isNearBigBang, secondsSince, sinceWords } from "./since";
export { isSinceDate, type HistoryDate, type LineTiming, type SinceDate } from "./since-date";
export { LABEL_PX } from "./label-size";
export type { RulerLabel } from "./label-row";
export { finenessOf, labelBaseline, tickReach, ticks, ticksPassed, type Ruler, type Tick, type View } from "./ticks";
export { formatTiming } from "./timing-words";
