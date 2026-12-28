import { expect, test } from "bun:test";
import type { EntryTiming, GivenDate } from "../time";
import { placeAfter, toMinute, whenTaken } from "./index";

const date = (from: GivenDate["from"]): GivenDate => ({ v: 1, from, about: false });
const taken = date({ year: 2009, month: 6, day: 14, hour: 15, minute: 32, second: 10, ms: 250 });
const toTheMinute = date({ year: 2009, month: 6, day: 14, hour: 15, minute: 32 });
const at = (year: number, end: EntryTiming["end"] = null): EntryTiming => ({ start: date({ year }), end });
const fresh = { base: null, timing: at(2026), chosen: false, unplaced: false };

test("a photo's date is told to the minute, and one that says less stays as it is", () => {
  expect(toMinute(taken)).toEqual(toTheMinute);
  expect(toMinute(date({ year: 2009, month: 6 }))).toEqual(date({ year: 2009, month: 6 }));
});

test("something new is offered the first date there is, until the person has said when", () => {
  expect(whenTaken([{ looked: true }, { looked: true, taken }], fresh)).toEqual(toTheMinute);
  expect(whenTaken([{ looked: true, taken }], { ...fresh, unplaced: true })).toEqual(toTheMinute);
  expect(whenTaken([{ looked: true, taken }], { ...fresh, chosen: true })).toBeNull();
});

test("photos without a date say so, once every one has been read", () => {
  expect(whenTaken([{ looked: true }, { looked: true }], fresh)).toBe("undated");
  expect(whenTaken([{ looked: true }, {}], fresh)).toBeNull();
  expect(whenTaken([], fresh)).toBeNull();
  expect(whenTaken([{ looked: true }], { ...fresh, chosen: true })).toBeNull();
  expect(whenTaken([{ looked: true }], { ...fresh, unplaced: true })).toBeNull();
});

test("a moment being changed is offered the date too, until its time is changed", () => {
  const changing = { base: at(2010), timing: at(2010), chosen: true, unplaced: false };
  const photos = [{ looked: true, taken }];
  expect(whenTaken(photos, changing)).toEqual(toTheMinute);
  expect(whenTaken(photos, { ...changing, timing: at(2011) })).toBeNull();
  expect(whenTaken(photos, { ...changing, unplaced: true })).toBeNull();
  expect(whenTaken([{ looked: true }], changing)).toBeNull();
  // It stands there already, or it is a stretch of time.
  const there = { start: toTheMinute, end: null };
  expect(whenTaken(photos, { ...changing, base: there, timing: there })).toBeNull();
  for (const end of ["ongoing", "unknown", date({ year: 2012 })] as const) {
    expect(whenTaken(photos, { ...changing, base: at(2008, end), timing: at(2008, end) })).toBeNull();
  }
});

test("a photo that is added goes after the ones that are there, on a whole number", () => {
  expect([placeAfter([]), placeAfter([1, 2]), placeAfter([1, 2.5]), placeAfter([-4])]).toEqual([1, 3, 3, 1]);
});
