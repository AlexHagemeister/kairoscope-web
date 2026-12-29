// A made-up life for tests. Nothing in it happened to anyone.

import { history } from "../history";
import { fromUnixMs, UTC, type GivenDate, type Moment, type Zones } from "../time";
import type { Item, Room } from "./prepare";

export const NOW: Moment = fromUnixMs(Date.UTC(2026, 11, 27, 18, 30, 12));
export const zones: Zones = { viewer: UTC, named: () => undefined };

/** The same numbers every run. */
export function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** `on(2009)`, `on(2009, 6)`, `on(2009, 6, 12)`, `on(2009, 6, 12, 19, 30)`. */
export const on = (year: number, month?: number, day?: number, hour?: number, minute?: number): GivenDate => ({
  v: 1,
  from: {
    year,
    ...(month !== undefined && { month }),
    ...(day !== undefined && { day }),
    ...(hour !== undefined && { hour }),
    ...(minute !== undefined && { minute }),
  },
  about: false,
});
export const around = (given: GivenDate): GivenDate => ({ ...given, about: true });

let made = 0;
export const event = (name: string, start: GivenDate): Item =>
  ({ id: `e${made++}`, kind: "own", name, timing: { start, end: null } });
export const span = (name: string, start: GivenDate | "unknown", end: GivenDate | "unknown" | "ongoing"): Item =>
  ({ id: `s${made++}`, kind: "own", name, timing: { start, end } });

const SPANS: Item[] = [
  span("Growing up in Alder Bay", on(1988), on(2006, 8)),
  span("The house on Fern Street", "unknown", around(on(1999))),
  span("Piano lessons", around(on(1995)), around(on(2002))),
  span("High school", on(2002, 9), on(2006, 6)),
  span("The band", around(on(2003)), on(2006, 8)),
  span("College", on(2006, 9), on(2010, 5)),
  span("Semester in Lisbon", on(2008, 9), on(2009, 1)),
  span("Working at the bakery", on(2007), "unknown"),
  span("With Robin", around(on(2008)), on(2013, 4)),
  span("The year in New Zealand", on(2010, 10), on(2011, 9)),
  span("Living in Portland", on(2011, 10), on(2017, 7)),
  span("First real job", on(2012, 1, 9), on(2015, 3, 27)),
  span("Training for the marathon", on(2014, 5), on(2014, 10, 5)),
  span("Freelancing", around(on(2015)), on(2018)),
  span("Grandpa’s illness", around(on(2015, 10)), on(2016, 3, 2)),
  span("Living by the lake", on(2017, 8), "ongoing"),
  span("With Sam", on(2016, 6, 18), "ongoing"),
  span("The studio", on(2018, 9), "ongoing"),
  span("Lockdown", on(2020, 3), around(on(2021))),
  span("Having a dog", on(2021, 5, 2), "ongoing"),
  span("Learning Portuguese", "unknown", "ongoing"),
  span("Two weeks in Japan", on(2024, 4, 3), on(2024, 4, 17)),
  span("Building the boat", on(2025, 2), "ongoing"),
  span("Home for the holidays", on(2026, 12, 22), "ongoing"),
];

const LOOSE: Item[] = [
  event("Learned to swim", around(on(1994))),
  event("Broke my arm", on(1997)),
  event("The big storm", around(on(1999))),
  event("First concert", on(2003)),
  event("Met Robin", on(2008)),
  event("That summer at the coast", { v: 1, from: { year: 2009, month: 6 }, to: { year: 2009, month: 8 }, about: false }),
  event("Quit smoking", on(2012, 11)),
  event("Moved the piano", around(on(2017, 9))),
];

const MOMENTS = [
  "Lunch with Ana", "A long walk", "Dinner at Theo’s", "The lighthouse", "Snow", "Call with Mum", "Rain all day",
  "Swim before work", "Finished the book", "Late train", "Bonfire", "Sam’s birthday", "Fixed the bike", "First frost",
  "Market with Lee", "Bad news", "Slept outside", "Museum", "The argument", "A good idea", "Ran ten miles",
  "Coffee, nothing else", "Watched the eclipse from the roof with everyone",
];

/** Spans, loose dates, and enough moments to make `count`, more of them lately, as in a real life. */
export function inventedLife(count: number, seed = 7): Item[] {
  const next = random(seed);
  const items = [...SPANS, ...LOOSE];
  for (let i = 0; items.length < count; i++) {
    const year = 2026 - Math.floor(30 * next() ** 2.2);
    const month = 1 + Math.floor(12 * next());
    const day = 1 + Math.floor((year === 2026 && month === 12 ? 26 : 28) * next());
    const date = next() < 0.6 ? on(year, month, day, Math.floor(24 * next()), Math.floor(60 * next())) : on(year, month, day);
    items.push({ ...event(MOMENTS[Math.floor(next() * MOMENTS.length)], date), id: `m${i}` });
  }
  return items;
}

export const historyItems: Item[] = history.map(({ id, name, start, end, importance }) =>
  ({ id, kind: "history", name, timing: { start, end }, importance }));

/**
 * The room `room()` in line.tsx measures in the app, by the screen's height: 390 by 844, 375 by 667, 390 by 664, 320 by 568,
 * and held sideways 874 by 402, 844 by 390, 667 by 375, and with a browser's bars showing 844 by 340 and 667 by 310. Measure again when the header or the hint row changes.
 */
export const ROOMS = {
  844: { height: 844, top: 149.83, bottom: 91.19, corner: 73, cornerRise: 80.2 },
  667: { height: 667, top: 142.75, bottom: 82.34, corner: 73, cornerRise: 71.34 },
  664: { height: 664, top: 142.63, bottom: 82.19, corner: 73, cornerRise: 71.19 },
  568: { height: 568, top: 155.5, bottom: 77.39, corner: 73, cornerRise: 66.39 },
  402: { height: 402, top: 94, bottom: 16, corner: 73, cornerRise: 62 },
  390: { height: 390, top: 94, bottom: 16, corner: 73, cornerRise: 62 },
  375: { height: 375, top: 94, bottom: 16, corner: 73, cornerRise: 62 },
  340: { height: 340, top: 94, bottom: 16, corner: 73, cornerRise: 62 },
  310: { height: 310, top: 94, bottom: 16, corner: 73, cornerRise: 62 },
} as const;
/** Held sideways, a phone with a notch and no home button keeps 21 px at its foot and some 62 at its sides. */
export const withInsets = (room: Room): Room => ({ ...room, bottom: 21, corner: room.corner + 56, cornerRise: room.cornerRise + 21 });
export const ROOM: Room = ROOMS[844];
/** Close to Jost at 13 px. */
export const measure = (text: string) => text.length * 6.3;
