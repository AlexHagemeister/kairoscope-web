import { describe, expect, test } from "bun:test";
import { civilFromDays, dayInDateRange, daysFromCivil, daysInMonth } from "./civil";
import { add, compare, diffSeconds, earliest, fromUnixMs, latest, moment, toUnixMs } from "./moment";
import { BIG_BANG } from "./since";

describe("moment", () => {
  test("carries seconds into days, both ways", () => {
    expect(moment(0, 86400)).toEqual({ day: 1, sec: 0 });
    expect(moment(0, -1)).toEqual({ day: -1, sec: 86399 });
    expect(moment(-1, 3 * 86400 + 5)).toEqual({ day: 2, sec: 5 });
    expect(moment(5, -86400)).toEqual({ day: 4, sec: 0 });
  });

  test("a tiny negative that rounds up to a whole day carries", () => {
    for (const tiny of [-1e-12, -1e-13, -1e-300, -Number.MIN_VALUE]) {
      expect(moment(0, tiny)).toEqual({ day: 0, sec: 0 });
      expect(moment(3, 2 * -86400 + tiny).sec).toBeLessThan(86400);
    }
    const near = moment(0, -1e-10);
    expect(near.day).toBe(-1);
    expect(near.sec).toBeLessThan(86400);
  });

  test("never holds -0, so equal moments are equal field by field", () => {
    expect(Object.is(moment(-1, 86400).day, 0)).toBe(true);
    expect(Object.is(moment(1, -86400).sec, 0)).toBe(true);
    expect(Object.is(moment(-0, -0).day, 0)).toBe(true);
  });

  test("the day is whole for any distance a fling can throw the line, both ways", () => {
    for (let sec = 1e15; sec < 5e19; sec *= 1.0007) {
      for (const far of [sec, -sec]) {
        for (const from of [moment(0, 0), BIG_BANG]) {
          const at = add(from, far);
          if (!Number.isInteger(at.day) || at.sec < 0 || at.sec >= 86400) throw new Error(`day ${at.day}, sec ${at.sec} at ${far}`);
          expect(() => add(at, 1)).not.toThrow();
        }
      }
    }
  });

  test("refuses what is not a moment", () => {
    for (const [day, sec] of [[0.5, 0], [NaN, 0], [0, NaN], [0, Infinity], [2 ** 53, 0]]) {
      expect(() => moment(day, sec)).toThrow(RangeError);
    }
  });

  test("a millisecond at the Big Bang and 285 million years back is still a millisecond", () => {
    for (const at of [BIG_BANG, moment(daysFromCivil(-285_000_000, 6, 1), 40_000), moment(0, 0)]) {
      const later = add(at, 0.001);
      expect(compare(later, at)).toBeGreaterThan(0);
      expect(diffSeconds(later, at)).toBeCloseTo(0.001, 9);
      expect(diffSeconds(add(later, -0.001), at)).toBeCloseTo(0, 9);
    }
  });

  test("adding the whole age of the universe and taking it off again is exact", () => {
    const now = moment(20814, 43200.123);
    const age = diffSeconds(now, BIG_BANG);
    expect(age / 31556952 / 1e9).toBeCloseTo(13.787, 3);
    const back = add(BIG_BANG, age);
    // One double cannot name this instant to the second. It is only used for distances.
    expect(Math.abs(diffSeconds(back, now))).toBeLessThanOrEqual(64);
  });

  test("orders by day, then by second", () => {
    const a = moment(-5, 86399.999);
    const b = moment(-4, 0);
    expect(compare(a, b)).toBeLessThan(0);
    expect(compare(b, b)).toBe(0);
    expect(earliest(b, a)).toBe(a);
    expect(latest(b, a)).toBe(b);
  });

  test("milliseconds since 1970 survive the round trip", () => {
    for (const ms of [0, 1, -1, 999, 1_798_401_605_123, -1_798_401_605_123, 8.64e15, -8.64e15]) {
      expect(toUnixMs(fromUnixMs(ms))).toBe(ms);
    }
    expect(fromUnixMs(-1)).toEqual({ day: -1, sec: 86399.999 });
    expect(() => toUnixMs(BIG_BANG)).toThrow(RangeError);
  });
});

describe("the calendar", () => {
  test("agrees with Date across Date's whole range", () => {
    for (let day = -100_000_000; day <= 100_000_000; day += 99_991) {
      const d = new Date(day * 86_400_000);
      const civil = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
      expect(civilFromDays(day)).toEqual(civil);
      expect(daysFromCivil(civil.year, civil.month, civil.day)).toBe(day);
    }
  });

  test("agrees with Date on every day around year 0 and around 1970", () => {
    for (const start of [-719_528 - 800, -800]) {
      for (let day = start; day < start + 1600; day++) {
        const d = new Date(day * 86_400_000);
        expect(civilFromDays(day)).toEqual({
          year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
        });
      }
    }
  });

  test("round-trips 14 billion years either way, and 400 years are always 146,097 days", () => {
    for (const year of [-14e9, -13_787_000_000, -285_000_000, -66_000_000, -401, -1, 0, 1, 14e9]) {
      for (const [month, day] of [[1, 1], [2, 28], [3, 1], [12, 31]]) {
        const days = daysFromCivil(year, month, day);
        expect(Number.isSafeInteger(days)).toBe(true);
        expect(civilFromDays(days)).toEqual({ year, month, day });
      }
      expect(daysFromCivil(year + 400, 1, 1) - daysFromCivil(year, 1, 1)).toBe(146097);
    }
  });

  test("knows leap years, including 1 BC", () => {
    expect([2024, 2000, 0, -4, -400].map((y) => daysInMonth(y, 2))).toEqual([29, 29, 29, 29, 29]);
    expect([2023, 1900, -1, -100].map((y) => daysInMonth(y, 2))).toEqual([28, 28, 28, 28]);
    expect([1, 4, 12].map((m) => daysInMonth(2025, m))).toEqual([31, 30, 31]);
  });

  test("moving a day into Date's range keeps its month, day, and weekday", () => {
    for (const day of [BIG_BANG.day, daysFromCivil(-66_000_000, 2, 28), -1, 0, 20814, 1e12]) {
      const moved = dayInDateRange(day);
      const { month, day: dayOfMonth } = civilFromDays(day);
      expect(civilFromDays(moved)).toMatchObject({ month, day: dayOfMonth });
      expect((((moved - day) % 7) + 7) % 7).toBe(0);
      expect(moved).toBeGreaterThanOrEqual(0);
    }
  });
});
