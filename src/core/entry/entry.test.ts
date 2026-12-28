import { describe, expect, test } from "bun:test";
import { fixedZone, fromUnixMs, UTC, type EntryTiming } from "../time";
import {
  MAX_NAME_LENGTH, MAX_WORDS_LENGTH, parseEntryId, parseText, parseWhen, sameContent, type EntryProblem,
} from "./index";

const check = { zones: { viewer: UTC, named: () => undefined }, now: fromUnixMs(Date.UTC(2026, 11, 27, 12)) };
const year = (value: number, more = {}) => ({ v: 1, from: { year: value, ...more }, about: false }) as const;

describe("the name and the words", () => {
  test("come back as they were given", () => {
    const words = " Two lines,\n\tand a tab. 🌧 ";
    expect(parseText(" Rain ", words)).toEqual({ ok: true, value: { name: " Rain ", words } });
    expect(parseText("🌧", undefined)).toEqual({ ok: true, value: { name: "🌧" } });
  });

  test.each([undefined, null, "", " \n"])("words of %p are no words", (words) => {
    expect(parseText("Rain", words)).toEqual({ ok: true, value: { name: "Rain" } });
  });

  test.each<[unknown, unknown, EntryProblem]>([
    [undefined, undefined, "name_missing"],
    [null, undefined, "name_missing"],
    [" \u200b", undefined, "name_missing"],
    [7, undefined, "invalid_request"],
    ["Rain", 7, "invalid_request"],
    ["a\0", undefined, "text_unreadable"],
    ["Rain", "\ud83c", "text_unreadable"],
    ["x".repeat(MAX_NAME_LENGTH + 1), undefined, "name_too_long"],
    ["Rain", "x".repeat(MAX_WORDS_LENGTH + 1), "words_too_long"],
  ])("%# is refused", (name, words, problem) => {
    expect(parseText(name, words)).toEqual({ ok: false, problem });
  });

  test("may be exactly as long as the limit", () => {
    expect(parseText("x".repeat(MAX_NAME_LENGTH), "x".repeat(MAX_WORDS_LENGTH)).ok).toBe(true);
  });
});

describe("when", () => {
  test.each<[unknown, EntryProblem]>([
    [undefined, "date_missing"],
    [null, "date_missing"],
    [{ start: "unknown", end: null }, "date_missing"],
    [{ start: year(2009) }, "invalid_request"],
    [{ start: year(2009), end: null, type: "event" }, "invalid_request"],
    [{ start: { v: 1, from: { year: 2009, color: 1 }, about: false }, end: null }, "invalid_request"],
    [{ start: year(2009, { day: 3 }), end: null }, "date_invalid"],
    [{ start: year(2009, { month: 2, day: 30 }), end: null }, "date_invalid"],
    [{ start: { ...year(2009), said: "x".repeat(201) }, end: null }, "date_invalid"],
    [{ start: { ...year(2009), to: { year: 2008 } }, end: null }, "ends_before_start"],
    [{ start: year(2009), end: year(2008) }, "ends_before_start"],
    [{ start: year(2027), end: null }, "date_in_future"],
    [{ start: year(2009), end: year(2027) }, "date_in_future"],
  ])("%# is refused", (timing, problem) => {
    expect(parseWhen(timing, check)).toEqual({ ok: false, problem });
  });

  test("uses the person's zone and the slack", () => {
    const tomorrow = { start: year(2026, { month: 12, day: 28 }), end: null };
    expect(parseWhen(tomorrow, check).ok).toBe(false);
    expect(parseWhen(tomorrow, { ...check, slackSeconds: 14 * 3600 }).ok).toBe(true);
    expect(parseWhen(tomorrow, { ...check, zones: { ...check.zones, viewer: fixedZone(13 * 3600) } }).ok).toBe(true);
  });

  test("a timing that has not changed always passes, however odd", () => {
    const odd = { start: { v: 1, from: { year: 9999, mood: "?" }, about: false }, end: null } as unknown as EntryTiming;
    const reordered = { end: null, start: { about: false, from: { mood: "?", year: 9999 }, v: 1 } };
    expect(parseWhen(reordered, check, odd)).toEqual({ ok: true, value: odd });
    expect(parseWhen({ ...reordered, end: "ongoing" }, check, odd).ok).toBe(false);
  });
});

test("the same content is the same in any order of keys, and with undefined left out", () => {
  const a = { name: "Rain", timing: { start: year(2009), end: null } };
  expect(sameContent(a, { timing: { end: null, start: { about: false, from: { year: 2009 }, v: 1 } }, name: "Rain", words: undefined })).toBe(true);
  expect(sameContent(a, { ...a, words: "More" })).toBe(false);
  expect(sameContent(a, { ...a, timing: { ...a.timing, end: "ongoing" } })).toBe(false);
  expect(sameContent(a, { ...a, timing: { ...a.timing, start: year(2009, { month: 1 }) } })).toBe(false);
});

test("an ID is a UUID in either case", () => {
  expect(parseEntryId("0B8F4C1E-5A53-4D0C-9D3E-2F6F3A8F1C11")).toBe("0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11");
  for (const id of ["", "7", "0b8f4c1e5a534d0c9d3e2f6f3a8f1c11", "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11 "]) {
    expect(parseEntryId(id)).toBeNull();
  }
});
