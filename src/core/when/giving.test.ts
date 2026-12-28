import { describe, expect, test } from "bun:test";
import { formatTiming, fromUnixMs } from "../time";
import { intlZones, namedZone } from "../time/intl-zones";
import { back, covers, current, given, justNow, leaveOpen, lookAt, lookAtPlaced, offers, place, reshape, say, toggleAround, turnTo, type Giving, type WhenContext } from "./index";

const now = fromUnixMs(Date.parse("2026-12-27T20:00:05.400Z"));
const zones = { viewer: namedZone("America/Los_Angeles")!, named: intlZones.named };
const context: WhenContext = { now, zones, locale: "en-US" };
const begin = () => given({ start: justNow(context), end: null }, false);
const says = ({ timing }: Giving) => formatTiming(timing, "en-US");
/** Taps the first step with this label. */
const tap = (state: Giving, label: string) => {
  const after = state.side === "end" && typeof state.timing.start === "object" ? state.timing.start : undefined;
  const step = offers(state.at, context, { after }).flatMap(({ steps }) => steps).find((one) => one.label === label);
  if (!step) throw new Error(`No ${label}`);
  return place(state, step.date);
};
const type = (state: Giving, words: string) =>
  [...words].reduce((so, _, i) => say(so, words.slice(0, i + 1), context), state);

describe("saying when", () => {
  test("letter by letter ends in the same place as all at once", () => {
    for (const words of ["2003-07-14", "2009-06-14", "June 3, 2009 to June 9", "around 2009", "2003 to 2007", "1998 and still going", "ended 2015", "the 90s", "yesterday evening"]) {
      expect(says(type(begin(), words))).toBe(says(say(begin(), words, context)));
    }
  });

  test("words with no place wait for one, and go with it", () => {
    const waiting = type(begin(), "when we lived by the lake");
    expect(waiting.unplaced).toBe(true);
    const there = tap(tap(waiting, "1990s"), "1998");
    expect([there.unplaced, says(there), covers(current(there)!, "en-US")]).toEqual([false, "when we lived by the lake", "1998"]);
  });

  test("the eight dates, by steps", () => {
    const stretch = (state: Giving) => reshape(state, true, context);
    expect(says(tap(tap(begin(), "yesterday"), "evening"))).toBe("the evening of December 26, 2026");
    expect(says(tap(tap(tap(begin(), "2000s"), "2009"), "Jun"))).toBe("June 2009");
    expect(says(toggleAround(tap(tap(begin(), "2000s"), "2009")))).toBe("around 2009");
    expect(says(tap(begin(), "1990s"))).toBe("the 1990s");
    expect(says(tap(turnTo(tap(tap(stretch(begin()), "2000s"), "2003"), "end"), "2007"))).toBe("2003 to 2007");
    expect(says(leaveOpen(tap(tap(stretch(begin()), "1990s"), "1998"), "end", "ongoing"))).toBe("since 1998");
    expect(says(tap(tap(turnTo(stretch(begin()), "end"), "2010s"), "2015"))).toBe("until 2015");
  });

  test("a moment becomes a stretch and keeps what was said", () => {
    expect(says(reshape(tap(tap(begin(), "2000s"), "2003"), true, context))).toBe("from 2003");
    expect(says(reshape(tap(begin(), "1990s"), true, context))).toBe("from the 1990s");
    expect(reshape(begin(), true, context).timing).toEqual({ start: "unknown", end: "unknown" });
    expect(says(reshape(say(begin(), "ended 2015", context), false, context))).toBe("2015");
  });

  test("turning back at once undoes it", () => {
    for (const words of ["2003 to 2007", "the 90s", "yesterday evening", "since 1998"]) {
      const said = say(begin(), words, context);
      const stretch = said.timing.end !== null;
      expect(reshape(reshape(said, !stretch, context), stretch, context)).toEqual(said);
    }
  });

  test("the field replaces what it said before, and emptying it takes that back", () => {
    const range = say(begin(), "2003 to 2007", context);
    expect(says(say(range, "2003", context))).toBe("2003");
    expect(says(say(say(range, "", context), "2009", context))).toBe("2009");
    expect(say(range, "", context).chosen).toBe(false);
    const lake = tap(tap(type(begin(), "by the lake"), "1990s"), "1998");
    expect(says(say(lake, "", context))).toBe("1998");
    const longer = say(lake, "by the big lake", context);
    expect([longer.unplaced, says(longer)]).toEqual([false, "by the big lake"]);
  });

  test("words with no place survive every tap but a place", () => {
    const waiting = type(begin(), "by the lake");
    const stretch = reshape(waiting, true, context);
    for (const state of [stretch, turnTo(stretch, "end")]) {
      expect([state.words, state.unplaced]).toEqual(["by the lake", true]);
    }
    const around = toggleAround(type(tap(tap(begin(), "2000s"), "2009"), "by the lake"));
    expect([around.unplaced, around.timing.start]).toEqual([false, { v: 1, from: { year: 2009 }, about: true, said: "by the lake" }]);
    expect(leaveOpen(stretch, "end", "ongoing")).toMatchObject({ words: "", unplaced: false });
    expect(says(tap(tap(stretch, "1990s"), "1998"))).toBe("from by the lake");
  });

  test("a day still to come is not kept as the words for one that has been", () => {
    const ahead = type(begin(), "tomorrow");
    expect([ahead.unread, ahead.unplaced]).toEqual(["ahead", true]);
    expect(says(tap(tap(ahead, "1990s"), "1998"))).toBe("1998");
  });

  test("before a year, the steps start in its decade and nothing is answered yet", () => {
    const before = type(begin(), "before 1995");
    expect([before.unplaced, before.at?.from.year]).toEqual([true, 1990]);
    expect(says(tap(before, "1993"))).toBe("before 1995");
    expect(type(before, "by the lake").at).toBeNull();
    // A year they rule out is not in those words.
    expect(says(tap(before, "1997"))).toBe("1997");
    expect(says(back(tap(before, "1993"), context))).toBe("before 1995");
    expect(says(tap(place(before, before.at!), "1997"))).toBe("1997");
    expect(says(toggleAround(before))).toBe("before 1995");
    expect(toggleAround(before).timing.start).toMatchObject({ from: { year: 1990 }, to: { year: 1999 }, about: true });
    const end = turnTo(reshape(say(begin(), "2009", context), true, context), "end");
    expect(type(end, "before 1995").at).toBeNull();
  });

  test("words that name a year but no date start the steps there, and stay with what is picked", () => {
    const trips = type(begin(), "feb 30 2020");
    expect([trips.unplaced, trips.at]).toMatchObject([true, { from: { year: 2020 } }]);
    expect(says(tap(trips, "Feb"))).toBe("feb 30 2020");
    expect(tap(trips, "Feb").timing.start).toMatchObject({ from: { year: 2020, month: 2 } });
    // A place to start, and no limit: the year after 1995 was not 1995.
    expect(says(place(type(begin(), "the year after 1995"), { v: 1, from: { year: 2001 }, about: false }))).toBe("the year after 1995");
    const end = turnTo(reshape(say(begin(), "2022", context), true, context), "end");
    expect(type(end, "feb 30 2020").at).toBeNull();
  });

  test("words changed to a day still to come leave the date they were on", () => {
    const lake = tap(tap(type(begin(), "by the lake"), "1990s"), "1998");
    expect(type(lake, "tomorrow")).toMatchObject({ unread: "ahead", unplaced: true, timing: { start: { from: { year: 1998 } } } });
    expect(JSON.stringify(type(lake, "tomorrow").timing)).not.toContain("tomorrow");
  });

  test("a word about one end leaves the other alone", () => {
    const start = turnTo(reshape(say(begin(), "2003", context), true, context), "end");
    expect(says(say(start, "2007", context))).toBe("2003 to 2007");
  });

  test("going back loosens the answer", () => {
    const june = tap(tap(tap(begin(), "2000s"), "2009"), "Jun");
    expect(says(back(june, context))).toBe("2009");
    expect(says(back(back(june, context), context))).toBe("the 2000s");
    const out = back(back(back(june, context), context), context);
    expect([out.at, says(out)]).toEqual([null, "the 2000s"]);
  });
});

describe("where to look", () => {
  const home = { center: now, secPerPx: 1 / 60, width: 390 };
  test("stays when it can be seen, and goes when it cannot", () => {
    expect(lookAt(begin().timing, home, zones, now)).toBeNull();
    const year = say(begin(), "2009", context).timing;
    const gaze = lookAt(year, home, zones, now)!;
    const there = { center: { day: now.day + gaze.offset.day, sec: 0 }, secPerPx: gaze.secPerPx, width: 390 };
    expect(lookAt(year, there, zones, now)).toBeNull();
    expect(lookAt({ start: "unknown", end: "unknown" }, home, zones, now)).toBeNull();
  });
  test("draws back to show what just happened, with the present in its place", () => {
    const { timing } = begin();
    const gaze = lookAtPlaced(timing, { ...home, center: { ...now, sec: now.sec + 50 } }, zones, { ...now, sec: now.sec + 50 })!;
    expect([gaze.offset, gaze.secPerPx > 0.4, gaze.secPerPx < 1]).toEqual([{ day: 0, sec: 0 }, true, true]);
  });
});
