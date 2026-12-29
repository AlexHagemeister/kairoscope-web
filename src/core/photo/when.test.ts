import { describe, expect, test } from "bun:test";
import { fixedZone, fromUnixMs, UTC, type EntryTiming, type GivenDate } from "../time";
import { answerIsFor, answerIsOf, covering, ownTime, photoTimes, placeAfter, roughCover, toMinute, whenTaken } from "./index";
import { given, place, say, told } from "../when";

const date = (from: GivenDate["from"]): GivenDate => ({ v: 1, from, about: false });
const taken = date({ year: 2009, month: 6, day: 14, hour: 15, minute: 32, second: 10, ms: 250 });
const toTheMinute = date({ year: 2009, month: 6, day: 14, hour: 15, minute: 32 });
const at = (year: number, end: EntryTiming["end"] = null): EntryTiming => ({ start: date({ year }), end });
const fresh = { kept: [], base: null, timing: at(2026), chosen: false, unplaced: false };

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
  const changing = { kept: [], base: at(2010), timing: at(2010), chosen: true, unplaced: false };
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

test("changing a moment offers the date of a photo it has already, after that of one just picked", () => {
  const changing = { kept: [{}, { taken }], base: at(2010), timing: at(2010), chosen: true, unplaced: false };
  const other = date({ year: 2012, month: 1, day: 2 });
  expect(whenTaken([], changing)).toEqual(toTheMinute);
  expect(whenTaken([{ looked: true }], changing)).toEqual(toTheMinute);
  expect(whenTaken([{ looked: true, taken: other }], changing)).toEqual(other);
  expect(whenTaken([], { ...changing, timing: at(2011) })).toBeNull();
  expect(whenTaken([], { ...changing, unplaced: true })).toBeNull();
  expect(whenTaken([], { ...changing, kept: [{}] })).toBeNull();
  expect(whenTaken([], { ...changing, base: at(2008, "ongoing"), timing: at(2008, "ongoing") })).toBeNull();
  // It has the date of one of them, so they have answered that already.
  const there = { start: toTheMinute, end: null };
  expect(whenTaken([], { ...changing, kept: [{ taken: other }, { taken }], base: there, timing: there })).toBeNull();
  expect(whenTaken([{ looked: true, taken: other }], { ...changing, base: there, timing: there })).toEqual(other);
});

test("a photo that is added goes after the ones that are there, on a whole number", () => {
  expect([placeAfter([]), placeAfter([1, 2]), placeAfter([1, 2.5]), placeAfter([-4])]).toEqual([1, 3, 3, 1]);
});

const check = { zones: { viewer: UTC, named: () => undefined }, now: fromUnixMs(Date.UTC(2026, 11, 29, 12)) };

test("a photo by itself was when it was taken, unless its file does not say or cannot be right", () => {
  expect(ownTime(taken, check)).toEqual({ start: toTheMinute, end: null });
  expect(ownTime(undefined, check)).toBeNull();
  expect(ownTime(date({ year: 2031, month: 1, day: 1 }), check)).toBeNull();
  // Later here than there, and still past.
  const offset = date({ year: 2026, month: 12, day: 29, hour: 23, minute: 5, offsetMin: 780 });
  expect(ownTime(offset, { ...check, zones: { ...check.zones, viewer: fixedZone(-480) } })).toEqual({ start: offset, end: null });
});

test("several cover the days from the first to the last, whatever order they are in", () => {
  const on = (day: number, hour?: number): EntryTiming => ({ start: date({ year: 2009, month: 6, day, ...(hour !== undefined && { hour }) }), end: null });
  const day = (of: number) => date({ year: 2009, month: 6, day: of });
  expect(covering([on(9, 3), on(3, 15), on(5, 1)], check)).toEqual({ start: day(3), end: day(9) });
  expect(covering([on(3, 15), on(3, 9)], check)).toEqual({ start: day(3), end: null });
  expect(covering([on(3, 15)], check)).toEqual(on(3, 15));
  expect(covering([], check)).toBeNull();
});

test("several with the same answer cover that answer, and one still going keeps the rest open", () => {
  const since = (year: number): EntryTiming => ({ start: date({ year }), end: "ongoing" });
  expect(covering([since(2009), since(2009)], check)).toEqual(since(2009));
  expect(covering([since(2009), { start: date({ year: 2003 }), end: null }], check)).toEqual(since(2003));
  const unsure: EntryTiming = { start: date({ year: 2009 }), end: "unknown" };
  expect(covering([unsure, { start: date({ year: 2009 }), end: null }], check)).toEqual(unsure);
});

test("an answer is for the photos without a date, and a held place or a change of dates is for all", () => {
  const [a, b, said] = [2009, 2015, 2001].map((year): EntryTiming => ({ start: date({ year }), end: null }));
  const answered = (when: (EntryTiming | null)[], isHeld = false, later = when) =>
    photoTimes(later, { timing: said, of: answerIsOf(when, isHeld) });
  expect(photoTimes([a, null, b], null)).toEqual([a, null, b]);
  // Whatever order they are picked in.
  expect(answered([a, null])).toEqual([a, said]);
  expect(answered([null], false, [null, a])).toEqual([said, a]);
  // The ones it was for are left out.
  expect(answered([a, null], false, [a])).toEqual([a]);
  expect(answered([a, b])).toEqual([said, said]);
  expect(answered([a, null], true)).toEqual([said, said]);
  // Held or said before any was picked.
  expect(answered([], false, [a, null])).toEqual([said, said]);
});

describe("whom an answer is for, while it is typed and photos are picked", () => {
  const context = { now: check.now, zones: check.zones, locale: "en-US" };
  const [a, b] = [2009, 2015].map((year): EntryTiming => ({ start: date({ year }), end: null }));
  /** What the adding screen does: whom it is for is asked with every letter, and again when the title or the photos change. */
  function screen() {
    let giving = given({ start: date({ year: 2026 }), end: null }, false);
    let own: (EntryTiming | null)[] = [];
    let of: "undated" | "all" | null = null;
    let isHeld = false;
    const ask = () => answerIsFor({ own, isOneThing: told(giving, "").title !== "", isRead: true }, isHeld);
    const settle = () => void (giving.chosen && (of ??= ask()));
    return {
      type(words: string) {
        // The title is still the one from the letter before when the answer comes in, as on the screen.
        for (let i = 1; i <= words.length; i++) {
          const before = ask();
          giving = say(giving, words.slice(0, i), context);
          of = before;
          settle();
        }
      },
      say(words: string) {
        const before = ask();
        giving = say(giving, words, context);
        of = before;
        settle();
      },
      hold() {
        isHeld = true;
        giving = place(giving, date({ year: 2003 }));
        of = ask();
      },
      pick(photos: (EntryTiming | null)[]) {
        own = photos;
        settle();
      },
      years: () => photoTimes(own, giving.chosen ? { timing: giving.timing, of: of ?? "all" } : null).map((time) => time && typeof time.start === "object" ? time.start.from.year : null),
    };
  }
  test("letter by letter, the ones with a date keep it", () => {
    const one = screen();
    one.pick([a, b, null]);
    one.type("yesterday evening");
    expect(one.years()).toEqual([2009, 2015, 2026]);
  });
  test("a sentence cut down to its date", () => {
    const one = screen();
    one.pick([a, b, null]);
    one.type("trip 2003");
    one.say("2003");
    expect(one.years()).toEqual([2009, 2015, 2003]);
  });
  test("a date said before any is picked is for all of them", () => {
    for (const words of ["2003", "trip 2003"]) {
      const one = screen();
      one.type(words);
      one.pick([a, b, null]);
      one.pick([a, b]);
      expect(one.years()).toEqual([2003, 2003]);
    }
  });
  test("a held place is for all of them", () => {
    for (const isFirst of [true, false]) {
      const one = screen();
      if (isFirst) one.hold();
      one.pick([a, null]);
      if (!isFirst) one.hold();
      expect(one.years()).toEqual([2003, 2003]);
    }
  });
  test("nobody can tell while they are read", () => expect(answerIsFor({ own: [null, null], isOneThing: false, isRead: false }, false)).toBeNull());
});

test("hundreds are said from when to when as someone would say it, and up to today is up to now", () => {
  const cover = (a: GivenDate["from"], b: GivenDate["from"]) => roughCover({ start: date(a), end: date(b) }, check);
  const today = roughCover({ start: date({ year: 2009, month: 6, day: 14 }), end: "ongoing" }, check);
  expect(today).toEqual({ from: date({ year: 2009, month: 6 }), to: "now" });
  expect(cover({ year: 2009, month: 6, day: 14 }, { year: 2012, month: 3, day: 2 })).toEqual({ from: date({ year: 2009, month: 6 }), to: date({ year: 2012, month: 3 }) });
  // Within about a year the days still say something.
  const [a, b] = [{ year: 2009, month: 12, day: 28 }, { year: 2010, month: 1, day: 3 }];
  expect(cover(a, b)).toEqual({ from: date(a), to: date(b) });
  expect(cover({ year: 2009 }, { year: 2012 })).toEqual({ from: date({ year: 2009 }), to: date({ year: 2012 }) });
  expect(roughCover({ start: date(a), end: null }, check)).toBeNull();
  expect(roughCover({ start: date(a), end: "unknown" }, check)).toBeNull();
});
