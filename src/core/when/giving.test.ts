import { describe, expect, test } from "bun:test";
import { formatTiming, fromUnixMs } from "../time";
import { intlZones, namedZone } from "../time/intl-zones";
import { layout, prepare } from "../layout";
import { viewOf } from "../view";
import { covers, current, dateAt, discAt, given, justNow, leaveOpen, limitsOf, lookAt, lookAtPin, lookAtPlaced, lookAtPut, lookAtShown, loosen, markAt, pinOf, place, reshape, say, standing, takeName, tapped, toggleAround, told, turnTo, unsaid, type Giving, type WhenContext } from "./index";

const now = fromUnixMs(Date.parse("2026-12-27T20:00:05.400Z"));
const zones = { viewer: namedZone("America/Los_Angeles")!, named: intlZones.named };
const context: WhenContext = { now, zones, locale: "en-US" };
const begin = () => given({ start: justNow(context), end: null }, false);
const says = ({ timing }: Giving) => formatTiming(timing, "en-US");
const disc = discAt(context);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
/** Taps the mark with this name on the disc, where it stands. */
const tap = (state: Giving, name: string) => {
  const stand = standing(disc, state);
  const [grain, i] = /s$/.test(name) ? ["far", disc.far.findIndex(({ first, last }) => first === parseInt(name) && last === first + 9)] as const
    : /^\d+$/.test(name) ? ["year", Number(name)] as const
    : name === "yesterday" ? ["day", markAt(disc, "day", disc.now) - 1] as const
    : name === "evening" ? ["part", markAt(disc, "day", stand.at) * 4 + 2] as const
    : ["month", markAt(disc, "year", stand.at) * 12 + MONTHS.indexOf(name)] as const;
  const next = tapped(disc, stand, grain, i, limitsOf(state, true));
  if (!next) throw new Error(`No ${name}`);
  return place(state, dateAt(disc, next)!);
};
/** Lets go of the finest thing said. */
const looser = (state: Giving) => place(state, dateAt(disc, loosen(disc, standing(disc, state), limitsOf(state, true))!)!);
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
    expect(says(looser(tap(before, "1993")))).toBe("before 1995");
    expect(says(tap(place(before, before.at!), "1997"))).toBe("1997");
    expect(says(toggleAround(before))).toBe("before 1995");
    expect(toggleAround(before).timing.start).toMatchObject({ from: { year: 1990 }, to: { year: 1999 }, about: true });
    const end = turnTo(reshape(say(begin(), "2009", context), true, context), "end");
    expect(type(end, "before 1995").at).toBeNull();
  });

  test("words that name a year but no date turn the disc there, and stay with what is picked", () => {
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

  test("letting go loosens the answer", () => {
    const june = tap(tap(tap(begin(), "2000s"), "2009"), "Jun");
    expect(says(looser(june))).toBe("2009");
    expect(says(looser(looser(june)))).toBe("the 2000s");
  });
});

describe("what happened, said with when", () => {
  /** The title and the date as they stand for something with this title so far. */
  const stands = (state: Giving, title = "") => {
    const { title: name, giving } = told(state, title);
    return `${name} | ${says(giving)}`;
  };
  const go = (state: Giving) => told(state, "").giving;
  const born = type(begin(), "born March 3rd, 1984");

  test("it is the title, and nothing more has to be typed", () => {
    expect(stands(born)).toBe("born | March 3, 1984");
    expect([born.unplaced, born.chosen]).toEqual([false, true]);
    expect(stands(type(begin(), "college 2008 to 2012"))).toBe("college | 2008 to 2012");
  });

  test("letter by letter, no title is left behind", () => {
    const titles = [..."moved house 2009"].reduce<{ state: Giving; seen: string[] }>(({ state, seen }, _, i, all) => {
      const next = say(state, all.slice(0, i + 1).join(""), context);
      return { state: next, seen: [...seen, told(next, "").title] };
    }, { state: begin(), seen: [] }).seen;
    expect(new Set(titles)).toEqual(new Set(["", "moved house"]));
    expect(stands(say(born, "moved 2009", context))).toBe("moved | 2009");
    expect(stands(say(born, "2009", context))).toBe(" | 2009");
    const cleared = say(born, "", context);
    expect([told(cleared, "").title, cleared.chosen, cleared.timing]).toEqual(["", false, begin().timing]);
  });

  test("a title they gave stays, and the date keeps all the words", () =>
    expect(stands(born, "The first of us")).toBe("The first of us | born March 3rd, 1984"));

  test("a title they went on to write in is theirs, and the date does not say it again", () => {
    const taken = takeName(go(born));
    expect(stands(taken, "born in Lisbon")).toBe("born in Lisbon | March 3, 1984");
    // Emptied by hand, it does not come back.
    expect(stands(taken)).toBe(" | March 3, 1984");
    expect(stands(say(taken, "2009", context))).toBe(" | 2009");
  });

  test("a title typed by hand stays theirs when it is emptied, until they say something else about when", () => {
    const written = takeName(told(born, "Trip").giving);
    expect(stands(written, "Tri")).toBe("Tri | born March 3rd, 1984");
    expect(stands(written)).toBe(" | born March 3rd, 1984");
    expect(stands(type(written, "moved 2009"))).toBe("moved | 2009");
  });

  test("words that wait for a place stay when the title is written in", () => {
    const placed = place(go(born), { v: 1, from: { year: 1984 }, about: false });
    const waiting = takeName(told(type(placed, "right before the big move"), "").giving);
    expect([waiting.words, waiting.unplaced, told(waiting, "").title]).toEqual(["right before the big move", true, ""]);
    expect(stands(place(waiting, { v: 1, from: { year: 1984, month: 3 }, about: false }), "born!")).toBe("born! | right before the big move");
  });

  test("what is still to come keeps its name for the day it is given", () => {
    const party = type(begin(), "party in 2030");
    expect([party.unread, party.unplaced, told(party, "").title]).toEqual(["ahead", true, ""]);
    expect(stands(tap(tap(party, "2010s"), "2015"))).toBe("party | 2015");
  });

  test("an age said first keeps the title once it is placed", () =>
    expect(stands(tap(tap(type(begin(), "when i was 8 we moved to oakland"), "1990s"), "1998"))).toBe("we moved to oakland | when i was 8"));

  test("it stays with every other answer about when", () => {
    const june = { v: 1 as const, from: { year: 1984, month: 6 }, about: false };
    expect(stands(place(go(born), june))).toBe("born | June 1984");
    expect(stands(looser(go(born)))).toBe("born | March 1984");
    expect(stands(toggleAround(go(born)))).toBe("born | around March 3, 1984");
    const stretch = reshape(go(born), true, context);
    expect(stands(stretch)).toBe("born | from March 3, 1984");
    expect(stands(leaveOpen(stretch, "end", "ongoing"))).toBe("born | since March 3, 1984");
    expect(stands(place(turnTo(stretch, "end"), { ...june, from: { year: 1990 } }))).toBe("born | March 3, 1984 to 1990");
    expect(stands(reshape(stretch, false, context))).toBe("born | March 3, 1984");
    // And with a new date typed after one of those. New words for what happened take its place.
    const placed = place(go(born), june);
    expect(stands(type(placed, "1985"))).toBe("born | 1985");
    expect(stands(type(placed, "moved 1985"))).toBe("moved | 1985");
    expect(stands(say(type(placed, "moved 1985"), "", context))).toBe("born | June 1984");
  });

  test("words with no date in them are what happened, once they have one", () => {
    const lake = type(begin(), "we lived by the lake");
    expect([told(lake, "").title, lake.unplaced]).toEqual(["", true]);
    const there = tap(tap(lake, "1990s"), "1998");
    expect(stands(there)).toBe("we lived by the lake | 1998");
    expect(stands(there, "The lake")).toBe("The lake | we lived by the lake");
    expect(stands(type(go(there), "we lived by the big lake"))).toBe("we lived by the big lake | 1998");
    expect(told(say(go(there), "", context), "").title).toBe("");
    // These only say when, and a title would be made up.
    for (const words of ["when we lived by the lake", "before 1995", "a while back"]) expect(told(place(type(begin(), words), { v: 1, from: { year: 1990 }, about: false }), "").title).toBe("");
  });

  test("an age with no birth on the line keeps its words beside the date it is given", () =>
    expect(stands(tap(tap(type(begin(), "broke my arm when I was eight"), "1990s"), "1998"))).toBe("broke my arm | when I was eight"));

  test("what the end of a stretch is called is not what the stretch is called", () => {
    const end = turnTo(reshape(say(begin(), "2003", context), true, context), "end");
    expect(stands(say(end, "moved out 2007", context))).toBe(" | 2003, until moved out 2007");
    expect(told(place(type(end, "we left the lake"), { v: 1, from: { year: 2007 }, about: false }), "").title).toBe("");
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
  test("goes far enough back to see around what is going on since nobody knows when", () => {
    const timing = { start: "unknown", end: "ongoing" } as const;
    const gaze = lookAtShown(timing, home, zones, now)!;
    const across = (gaze.secPerPx * 390) / 31_556_952;
    expect([across > 12, across < 30]).toEqual([true, true]);
    expect(lookAtShown(timing, viewOf(gaze, now, 390), zones, now)).toBeNull();
    // Where it has its name only closer in, it goes there.
    const named = { closest: 20, widest: 9000 };
    const near = lookAtShown(timing, home, zones, now, named)!;
    expect([near.secPerPx > 1.5 * named.closest, near.secPerPx <= named.widest / 1.5 + 1e-6]).toEqual([true, true]);
    expect(lookAtShown(timing, viewOf(near, now, 390), zones, now, named)).toBeNull();
  });
  test("draws back to show what just happened, with the present in its place", () => {
    const { timing } = begin();
    const gaze = lookAtPlaced(timing, { ...home, center: { ...now, sec: now.sec + 50 } }, zones, { ...now, sec: now.sec + 50 })!;
    expect([gaze.offset, gaze.secPerPx > 0.4, gaze.secPerPx < 1]).toEqual([{ day: 0, sec: 0 }, true, true]);
  });
  test("what is added just now stands where it was begun, and a photo taken later at its own minute", () => {
    const at = (seconds: number) => ({ ...now, sec: now.sec + seconds });
    const minute = (seconds: number) => ({ start: justNow({ ...context, now: at(seconds) }), end: null });
    const began = at(10);
    expect(pinOf(minute(10), began, zones, at(300))).toEqual(began);
    // Still going, and just gone.
    for (const seconds of [95, 125]) {
      const pin = pinOf(minute(95), began, zones, at(seconds))!;
      expect([pin.sec > began.sec, pin.sec <= at(seconds).sec]).toEqual([true, true]);
    }
    for (const words of ["2009", "today", "an hour ago", "2003 to 2007"]) expect(pinOf(say(begin(), words, context).timing, began, zones, at(10))).toBeNull();
    expect(lookAtPin(began, { ...home, center: began }, at(12))).toBeNull();
    const gaze = lookAtPin(at(95), { ...home, center: began }, at(100))!;
    expect([gaze.offset.day * 86_400 + gaze.offset.sec, gaze.secPerPx]).toEqual([-5, home.secPerPx]);
  });
  test("once it is put up the present is exactly in its place again, for someone who came from there", () => {
    const later = { ...now, sec: now.sec + 50 };
    const put = (words: string, secPerPx: number, rested = [now]) => lookAtPut(say(begin(), words, context).timing, { ...home, secPerPx, center: now }, zones, later, rested);
    const present = { day: 0, sec: 0 };
    // What just happened stands beside it, from far out nothing seems to move, and what is in view stays so.
    expect(put("just now", home.secPerPx)).toEqual(lookAtPlaced(begin().timing, { ...home, center: later }, zones, later));
    expect(put("just now", 1 / 600)).toEqual(put("just now", home.secPerPx));
    expect(put("just now", 3600)).toEqual({ offset: present, secPerPx: 3600 });
    expect(put("12 minutes ago", 10)).toEqual({ offset: present, secPerPx: 10 });
    // Someone who has gone elsewhere meanwhile stays there.
    expect(put("12 minutes ago", 10, [{ ...now, day: now.day - 1 }])).toBeNull();
    expect(put("12 minutes ago", 10, [])).toBeNull();
  });
  test("draws back far enough to show a photo that was just taken, also as its minute begins", () => {
    const room = { height: 844, top: 149.83, bottom: 91.19 };
    for (const [taken, after] of [[0, 1], [2, 2], [6, 2], [15, 5], [59, 2]]) {
      const start = justNow({ ...context, now: { ...now, sec: now.sec + taken } });
      const put = { ...now, sec: now.sec + taken + after };
      const timing = { start, end: null };
      const gaze = lookAtPlaced(timing, { ...home, center: put }, zones, put)!;
      const photos = [{ id: "p", entryId: "a", taken: start, ratio: 0.75, place: 1 }];
      const prepared = prepare([{ id: "a", kind: "own", name: "", timing }], { zones, now: put, room, photos, measure: (text) => text.length * 6 });
      expect([taken, layout(prepared, viewOf(gaze, put, 390), put).stacks[0]?.sheets[0].opacity]).toEqual([taken, 1]);
    }
  });
  test("draws back further for what was around now, so that one is not inside of it", () => {
    const at = { year: 2026, month: 12, day: 27, hour: 12, offsetMin: -480 };
    for (const from of [{ ...at, minute: 0 }, at]) {
      const timing = { start: { v: 1, from, about: true }, end: null } as const;
      const gaze = lookAtPlaced(timing, home, zones, now)!;
      const room = { height: 844, top: 149.83, bottom: 91.19 };
      const prepared = prepare([{ id: "a", kind: "own", name: "Tea", timing }], { zones, now, room, measure: (text) => text.length * 6 });
      const [name] = layout(prepared, viewOf(gaze, now, 390), now).hangs;
      expect([gaze.offset, name.opacity]).toEqual([{ day: 0, sec: 0 }, 1]);
    }
  });
});

describe("nobody says when any more", () => {
  const start = given({ start: justNow(context), end: null }, false);
  const now = { timing: { start: justNow(context), end: null }, chosen: false, side: "start", words: "", unread: null, unplaced: false };
  test("it is just now again, also after a stretch", () => {
    expect(unsaid(say(start, "summer 2009", context), context)).toMatchObject(now);
    expect(unsaid(say(start, "2003 to 2007", context), context)).toMatchObject(now);
  });
  test("what happened stays", () => expect(unsaid(say(start, "born March 3rd, 1984", context), context)).toMatchObject({ ...now, name: "born" }));
  test("words that never had a place of their own wait for one again", () => {
    const placed = place(say(start, "when we were happy", context), { v: 1, from: { year: 1998 }, about: false });
    expect(unsaid(placed, context)).toMatchObject({ words: "when we were happy", unread: "unclear", unplaced: true, chosen: false });
  });
});
