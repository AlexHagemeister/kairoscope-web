import { describe, expect, test } from "bun:test";
import { formatGiven, fromUnixMs, type GivenDate } from "@/core/time";
import { intlZones, namedZone } from "@/core/time/intl-zones";
import { dateAt, discAt, engraved, given, justNow, limitsOf, markAt, reshape, say, standing, type Giving, type Grain, type Stand } from "@/core/when";
import { gearsOf, ringOf } from "./gears";
import { createWheel } from "./wheel";

const zones = { viewer: namedZone("America/Los_Angeles")!, named: intlZones.named };
const at = (iso: string) => ({ now: fromUnixMs(Date.parse(iso)), zones, tz: "America/Los_Angeles", locale: "en-US" });
/** Tuesday, December 29, 2026, 10:10 PM. */
const evening = at("2026-12-30T06:10:00Z");
type Cut = Exclude<Grain, "minute">;

/** A finger on the disc. Every ring lies 60 px under the one before, and `s` is px along it from the middle. */
function hand(typed: string | null, { context = evening, stretch = false, calm = false, canBeNow = true } = {}) {
  const disc = discAt(context);
  let giving: Giving = given({ start: justNow(context), end: null }, false);
  if (typed) giving = say(giving, typed, context);
  if (stretch) giving = reshape(giving, true, context);
  const show = (stand: Stand) => {
    const date: GivenDate | null = dateAt(disc, stand);
    return date && formatGiven(date, "en-US");
  };
  const said: (string | null)[] = [];
  const wheel = createWheel({ disc, limits: limitsOf(giving, canBeNow), stand: standing(disc, giving) }, () => calm, {
    onReading() {}, onRest: (stand) => void said.push(show(stand)), click() {}, onMove() {},
  });
  let time = 1000;
  const run = (ms: number) => {
    for (let left = ms; left > 0; left -= 10) wheel.tick(Math.min(10, left) / 1000);
    time += ms;
  };
  const y = (grain: Cut) => ringOf(grain) * 60;
  const self = {
    wheel, said, run, show,
    settle: () => {
      for (let i = 0; i < 2000 && wheel.isMoving; i++) run(10);
      return said.at(-1);
    },
    /** Where a mark stands now. */
    where: (grain: Cut, i: number) => (wheel.gears.edges(grain, i)[0] + wheel.gears.edges(grain, i)[1]) / 2 - wheel.px(ringOf(grain)),
    tap(grain: Cut, s: number) {
      wheel.down(1, grain, s, s, y(grain), time);
      run(40);
      wheel.up(1, time, false);
    },
    drag(grain: Cut, from: number, by: number) {
      wheel.down(1, grain, from, from, y(grain), time);
      for (let k = 1; k <= 20; k++) {
        run(10);
        wheel.move(1, from + (by * k) / 20, from + (by * k) / 20, y(grain), time);
      }
      run(100);
      wheel.up(1, time, false);
    },
    far: (first: number) => disc.far.findIndex((mark) => mark.first === first),
  };
  return self;
}

describe("a tap where nothing is engraved does nothing", () => {
  test.each<[string | null, Cut, number]>([
    ["today", "day", 90], ["today", "year", 110], ["today", "month", 90], ["today", "far", 90], [null, "year", 110], [null, "far", 90], ["today at 9pm", "hour", 70],
    ["13–13.8 billion years ago", "far", -60], ["about 13.8 billion years ago", "year", -60],
  ])("%s, %s ring, %d px from the middle", (typed, grain, s) => {
    const one = hand(typed);
    one.tap(grain, s);
    one.settle();
    expect(one.said).toEqual([]);
  });
  test("but the mark that holds the present is all there, however little of it has been", () => {
    const one = hand(null, { context: at("2027-01-01T09:00:00Z") });
    const now = one.wheel.gears.now[1] - one.wheel.px(1);
    one.tap("year", now + 12);
    expect(one.settle()).toBe("2027");
  });
  test("nor before the beginning of a stretch", () => {
    for (const [began, grain, s] of [["2009", "year", -58], ["June 2009", "month", -52], ["June 14, 2009", "day", -40]] as const) {
      const one = hand(began, { stretch: true });
      one.tap(grain, s);
      one.settle();
      expect(one.said).toEqual([]);
    }
  });
});

describe("tapping quickly", () => {
  for (const wait of [60, 160, 310, 410, 560]) {
    test(`the next ring, ${wait + 40} ms after: both count, and the second is what was under the finger`, () => {
      const one = hand(null);
      one.tap("far", one.where("far", one.far(2010)));
      one.run(wait);
      one.tap("year", one.where("year", 2016));
      expect(one.settle()).toBe("2016");
      expect(one.said).toContain("the 2010s");
    });
    test(`the same mark, ${wait + 40} ms after, wherever it is by then`, () => {
      const one = hand(null);
      one.tap("far", one.where("far", one.far(1960)));
      one.run(wait);
      expect(one.wheel.isMoving).toBe(true);
      one.tap("far", one.where("far", one.far(1960)));
      expect(one.settle()).toBe("the 1960s");
    });
  }
  test("a double-tap is one choice, also where the ring had nowhere to go, and with less motion", () => {
    for (const calm of [false, true]) for (const wait of [60, 160, 290, ...(calm ? [] : [410])]) for (const typed of [null, "2016"]) {
      if (typed && wait > 350) continue; // There the ring rests already.
      const one = hand(typed, { calm });
      const s = one.where("far", one.far(2010));
      one.tap("far", s);
      one.run(wait);
      one.tap("far", s);
      expect(one.settle()).toBe("the 2010s");
    }
  });
  test("later, one more tap lets go", () => {
    const one = hand("2016");
    one.tap("year", 0);
    one.run(400);
    expect(one.settle()).toBe("the 2010s");
    one.tap("year", 0);
    expect(one.settle()).toBe("2016");
    one.run(500);
    one.tap("year", 0);
    expect(one.settle()).toBe("the 2010s");
  });
  test("a second tap on nothing leaves the first on its way", () => {
    const one = hand(null);
    one.tap("far", one.where("far", one.far(2010)));
    one.run(100);
    one.tap("far", 5000);
    expect(one.settle()).toBe("the 2010s");
  });
  test("a turn during it goes on from where the ring is", () => {
    const one = hand("March 3, 1984");
    one.tap("day", 40 * 3);
    one.run(150);
    const from = one.wheel.px(1);
    one.wheel.down(1, "year", 0, 0, 60, 5000);
    one.wheel.move(1, 6, 6, 60, 5010);
    expect(Math.abs(one.wheel.px(1) - from)).toBeLessThan(7);
    expect(one.said).toEqual(["March 6, 1984"]);
    one.wheel.move(1, 58, 58, 60, 5200);
    one.run(300);
    one.wheel.up(1, 5500, false);
    expect(one.settle()).toBe("March 6, 1983");
  });
  test("a finger that rests on a ring until the last tap is done turns it from where it is then", () => {
    for (const [tapped, first] of [["far", 1990], ["year", 2007]] as const) for (const held of [100, 900, 1500]) {
      const one = hand("June 14, 2009");
      one.tap(tapped, one.where(tapped, tapped === "far" ? one.far(first) : first));
      one.run(100);
      one.wheel.down(1, "year", 0, 0, 60, 5000);
      one.run(held);
      const from = one.wheel.px(1);
      one.wheel.move(1, 6, 6, 60, 5000 + held);
      const began = one.wheel.px(1);
      expect(Math.abs(began - from)).toBeLessThan(7);
      one.wheel.move(1, 20, 20, 60, 5100 + held);
      expect(one.wheel.px(1)).toBeCloseTo(began - 14, 5);
      one.wheel.move(1, 6, 6, 60, 5200 + held);
      one.run(300);
      one.wheel.up(1, 5500 + held, false);
      if (held > 500) expect(one.settle()).toBe(tapped === "far" ? "June 14, 1999" : "June 14, 2007");
    }
  });
  test("a finer ring that runs by meanwhile means the one that was tapped first", () => {
    for (const wait of [60, 160, 310]) for (const [typed, first, then, says] of [
      ["2026", ["year", 2009], ["month", 5], "June 2009"], ["June 14, 2009", ["year", 2012], ["part", 2], "the evening of June 14, 2012"],
      ["June 2009", ["month", 2009 * 12 + 8], ["day", 14], "September 14, 2009"],
    ] as const) {
      const one = hand(typed);
      one.tap(first[0], one.where(first[0], first[1]));
      one.run(wait);
      // Whichever June, evening, or 14th is closest to the middle right then.
      const now = one.wheel.at.day;
      const seen = then[0] === "month" ? Array.from({ length: 3 }, (_, k) => (Math.floor(now / 365.25) + 1969 + k) * 12 + then[1])
        : then[0] === "part" ? [now * 4 + then[1]] : Array.from({ length: 62 }, (_, k) => now - 31 + k).filter((day) => new Date(day * 864e5).getUTCDate() === then[1]);
      const places = seen.map((i) => one.where(then[0], i)).sort((a, b) => Math.abs(a) - Math.abs(b));
      one.tap(then[0], places[0]);
      expect(one.settle()).toBe(says);
    }
  });
  test("so does one that is turned", () => {
    const one = hand("June 14, 2009");
    one.tap("year", one.where("year", 2012));
    one.run(150);
    one.wheel.down(1, "month", 0, 0, 120, 5000);
    one.wheel.move(1, 6, 6, 120, 5010);
    one.wheel.up(1, 5400, false);
    expect(one.settle()).toMatch(/ 2012$/);
  });
  test("a tap is there within about a second, however far the finest ring has to run", () => {
    const one = hand("June 14, 2009 at 3pm");
    one.tap("far", one.where("far", one.far(1990)));
    one.run(100);
    one.tap("hour", 0);
    one.run(1100);
    expect([one.wheel.isMoving, one.said.at(-1)?.includes(" 14, 199")]).toEqual([false, true]);
  });
  test("a ring that was let fly is caught, and says where it is", () => {
    const one = hand("1950");
    one.wheel.down(1, "year", 0, 0, 60, 1000);
    for (let k = 1; k <= 6; k++) one.wheel.move(1, -k * 25, -k * 25, 60, 1000 + k * 16);
    one.wheel.up(1, 1097, false);
    one.run(200);
    const here = one.wheel.px(1);
    one.tap("year", 0);
    const said = Number(one.settle());
    expect(Math.abs(said - here / 58)).toBeLessThan(1.1);
  });
});

test("where something has to stay said, the last lit ring keeps its light", () => {
  const kept = hand("the 1990s", { canBeNow: false });
  kept.tap("far", 0);
  kept.settle();
  expect([kept.said, kept.wheel.stand.said]).toEqual([[], "far"]);
  const free = hand("the 1990s");
  free.tap("far", 0);
  free.settle();
  expect([free.said, free.wheel.stand.said]).toEqual([[null], null]);
});

test("what it stands at in the end is what it said last, wherever a turning ring is caught", () => {
  for (const context of [evening, at("2027-01-01T09:00:00Z")]) for (const pace of [6, 12, 20, 30]) for (const wait of [30, 80, 150, 300]) for (const grain of ["hour", "month", "year"] as const) for (const s of [-60, 0, 60]) {
    const one = hand("December 29, 2026", { context });
    one.wheel.down(1, "day", 0, 0, 180, 1000);
    for (let k = 1; k <= 6; k++) one.wheel.move(1, -k * pace, -k * pace, 180, 1000 + k * 16);
    one.wheel.up(1, 1097, false);
    one.run(wait);
    one.tap(grain, s);
    one.settle();
    expect(one.said.at(-1) ?? "December 29, 2026").toBe(one.show(one.wheel.stand)!);
  }
});

test("a drag still stops at the present", () => {
  const one = hand("2024");
  one.drag("year", 100, -500);
  expect(one.settle()).toBe("2026");
});

describe("what has just begun is engraved", () => {
  const CUTS = ["far", "year", "month", "day", "part", "hour"] as const;
  /** The names that stand last on the rings, with the disc at the present. */
  const named = (iso: string) => {
    const disc = discAt(at(iso));
    const gears = gearsOf(disc);
    return CUTS.map((grain) => engraved(disc, grain, gears.lastUpTo(grain, gears.now[ringOf(grain)] + 200)).text);
  };
  test.each([
    ["a year, to the second", "2027-01-01T13:00:00Z", ["2020s", "2027", "Jan", "1", "morning", "5"]],
    ["a year, a second later", "2027-01-01T13:00:01Z", ["2020s", "2027", "Jan", "1", "morning", "5"]],
    ["a decade", "2030-01-01T13:00:00Z", ["2030s", "2030", "Jan", "1", "morning", "5"]],
    ["a month", "2026-11-01T13:00:00Z", ["2020s", "2026", "Nov", "1", "morning", "5"]],
    ["a day", "2026-11-18T13:00:02Z", ["2020s", "2026", "Nov", "18", "morning", "5"]],
    // The small hours stand with the night before, and the new day beside it.
    ["a year, at midnight", "2027-01-01T08:03:00Z", ["2020s", "2027", "Jan", "1", "night", "12"]],
    ["nothing", "2026-11-17T22:20:00Z", ["2020s", "2026", "Nov", "17", "afternoon", "2"]],
  ])("%s", (_, iso, names) => expect(named(iso)).toEqual(names));
  test("the mark that the index is on always is, and none that is ahead", () => {
    for (const iso of ["2027-01-01T13:00:00Z", "2027-01-01T08:03:00Z", "2026-11-17T22:20:00Z"]) {
      const disc = discAt(at(iso));
      const gears = gearsOf(disc);
      for (const grain of [...CUTS, "season"] as const) {
        const now = gears.now[ringOf(grain)];
        const last = gears.lastUpTo(grain, now);
        expect(last).toBeGreaterThanOrEqual(markAt(disc, grain, disc.now));
        expect(gears.edges(grain, last)[0]).toBeLessThanOrEqual(now);
        for (let px = now - 200; px < now; px += 7) {
          const [from, to] = gears.edges(grain, gears.lastUpTo(grain, px));
          expect(from - 1e-6 <= px && px <= to + 1e-6).toBe(true);
        }
      }
    }
  });
});
