// Calendar dates to day numbers and back: proleptic Gregorian, in integer math, with no Date.
// Years are astronomical: 0 is 1 BC, -1 is 2 BC. Valid past 14 billion years either way.
// The method is Howard Hinnant's (howardhinnant.github.io/date_algorithms.html): count in
// 400-year eras from March 1, so the leap day falls at the end of the year.

import { moment, type Moment } from "./moment";

const ERA_DAYS = 146097;

export interface CivilDate {
  year: number;
  /** 1 to 12. */
  month: number;
  /** 1 to 31. */
  day: number;
}

/** A clock and calendar reading with no zone attached: a day number and seconds into that day. */
export type LocalTime = Moment;

export function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * ERA_DAYS + dayOfEra - 719468;
}

export function civilFromDays(days: number): CivilDate {
  const z = days + 719468;
  const era = Math.floor(z / ERA_DAYS);
  const dayOfEra = z - era * ERA_DAYS;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shifted = Math.floor((5 * dayOfYear + 2) / 153);
  const month = shifted < 10 ? shifted + 3 : shifted - 9;
  return {
    year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0),
    month,
    day: dayOfYear - Math.floor((153 * shifted + 2) / 5) + 1,
  };
}

export function daysInMonth(year: number, month: number): number {
  return month === 12 ? 31 : daysFromCivil(year, month + 1, 1) - daysFromCivil(year, month, 1);
}

/** Midnight at the start of a calendar date. */
export function localMidnight(year: number, month = 1, day = 1): LocalTime {
  return moment(daysFromCivil(year, month, day), 0);
}

/** The day `days` moved into 1970 to 2369. The calendar and the weekdays both repeat every 400
 *  years, so the result has the same month, day, and weekday, and Date can hold it. */
export function dayInDateRange(days: number): number {
  return days - Math.floor(days / ERA_DAYS) * ERA_DAYS;
}

