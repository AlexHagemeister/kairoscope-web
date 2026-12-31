import { describe, expect, test } from "bun:test";
import { add, YEAR_SECONDS, type View } from "../time";
import { layout, prepare, type Mark, type Prepared } from "./index";
import { event, historyItems, inventedLife, measure, NOW, on, ROOMS, span, zones } from "./invented-life.fixture";
import { fittedAt, growsFor, mostOf, passesFrom, sizeAt } from "./size";
import { FIRST_RATE, INSIDE_SCREENS, LARGEST, LARGEST_NUMBER, LARGEST_SPAN, LAST_RATE, LIFE_GATHERS, MAX_NAME_PX, PASS_RATE, PASS_ZOOM, PASSED_SCREENS, PHONE_PX, SMALLEST, SWELL_ZOOM, SWELLS_FROM } from "./tuning";

const STEP = 1.02;
const FROM = 1e6;
/** The most that what one goes through is multiplied by. */
const MOST_PASSING = PASS_ZOOM ** ((LAST_RATE + PASS_RATE) / 2);

const AT_A_PLACE = { passes: 0, until: 0 };

describe.each([LARGEST, LARGEST_SPAN])("what grows to %d", (most) => {
  const size = (zoom: number, growth = AT_A_PLACE) => sizeAt(zoom, FROM, most, growth);
  /** How much of the zoom its size takes on, there. */
  const rateAt = (zoom: number, growth = AT_A_PLACE) => Math.log(size(zoom / 1.001, growth) / size(zoom, growth)) / Math.log(1.001);

  test("it begins as a speck and grows without a stop until it is as large as it gets", () => {
    expect(size(FROM)).toBeCloseTo(SMALLEST * SWELLS_FROM, 9);
    const grown = FROM / Math.exp(growsFor(most));
    for (let zoom = FROM / 1.0001; zoom > grown * 1.01; zoom /= STEP) expect(rateAt(zoom)).toBeGreaterThan(LAST_RATE - 1e-3);
    expect(size(grown)).toBeCloseTo(most, 9);
    expect(size(1e-6)).toBeCloseTo(most, 9);
  });

  test("that takes a factor of more than 15 in zoom", () => {
    expect(Math.exp(growsFor(most))).toBeGreaterThan(15);
  });

  test("a stretch of time never stops growing, from a speck until one has gone through it", () => {
    for (const wide of [4, 15, 60]) {
      const passes = FROM / wide;
      const growth = { passes, until: passes };
      for (let zoom = FROM / 1.0001; zoom > passes / PASS_ZOOM; zoom /= STEP) expect(rateAt(zoom, growth)).toBeGreaterThan(LAST_RATE - 1e-3);
      expect(size(passes, growth)).toBeLessThanOrEqual(most + 1e-9);
      // Large by then, and no wall: a name is some 30 px at the most, and all but gone.
      expect(size(passes / PASS_ZOOM, growth)).toBeLessThan(most * MOST_PASSING + 1e-9);
    }
  });

  // Lanes rest on this: two that stand apart where one of them comes in stand apart from there on.
  test("what it is fitted for grows more slowly than the room between things, and it is never larger until one goes through it", () => {
    for (let zoom = FROM; zoom > 1; zoom /= STEP) {
      expect(fittedAt(zoom / STEP, FROM, most) / fittedAt(zoom, FROM, most)).toBeLessThan(STEP);
      for (const until of [0, FROM / 5, FROM / 60, 1]) expect(size(zoom, { passes: 0, until })).toBeLessThanOrEqual(fittedAt(zoom, FROM, most) + 1e-12);
    }
  });
});

test("one goes through what is wider than the screen, and its name lies in its own line by then", () => {
  const year = YEAR_SECONDS;
  for (const screens of [PASSED_SCREENS, 6, 3]) expect(year / passesFrom({ closest: year / (screens * PHONE_PX), widest: year }, year) / PHONE_PX).toBeGreaterThanOrEqual(INSIDE_SCREENS - 1e-9);
  expect(MAX_NAME_PX * LARGEST_SPAN * MOST_PASSING).toBeLessThan(INSIDE_SCREENS * PHONE_PX);
  // One that leaves sooner makes way for something, and one that never leaves is not gone through.
  expect([passesFrom({ closest: year / PHONE_PX, widest: year }, year), passesFrom({ closest: 0, widest: year }, year)]).toEqual([0, 0]);
});

test("a person's own stretch stops growing sooner than a moment, since its name is there for longer", () => {
  const of = (end: null | "ongoing") => mostOf({ id: "", kind: "own", name: "", timing: { start: "unknown", end } });
  expect([of(null), of("ongoing")]).toEqual([LARGEST, LARGEST_SPAN]);
});

/** By the screen's height, what history has no room for at any zoom. Before names grew it was the same. Shorten these when you can. */
const ONE_LANE = ["hydrogen-nuclei", "matter-remains", "antimatter-burns", "clear-space", "solar-system", "moon-forms", "soft-bodied-life", "neanderthals", "blombos", "australia", "dogs", "green-sahara", "holocene", "gobekli-tepe", "bantu", "wheel", "caral", "indus-cities", "alphabet", "confucius", "teotihuacan", "roman-empire", "maya-cities", "great-zimbabwe", "machu-picchu", "atlantic-slave-trade", "influenza", "holocaust", "china-famine", "rwanda", "space-station"];
const THREE_LANES = ["green-sahara", "bantu", "indus-cities", "teotihuacan", "machu-picchu", "space-station"];
const NO_ROOM: Record<string, readonly string[]> = { 844: ["bantu", "indus-cities", "space-station"], 667: THREE_LANES, 664: THREE_LANES };

test("every other piece of history shows at some zoom on every screen", () => {
  for (const [height, room] of Object.entries(ROOMS)) {
    const { history } = prepare(historyItems, { zones, now: NOW, room, measure });
    const shown = new Set(history.map(({ item }) => item.id));
    const missing = historyItems.map(({ id }) => id).filter((id) => !shown.has(id) && !(NO_ROOM[height] ?? ONE_LANE).includes(id));
    expect({ height, missing }).toEqual({ height, missing: [] });
  }
});

describe("on the line", () => {
  const items = [...inventedLife(300), ...historyItems];
  const everything = ([[844, 390], [390, 844], [375, 667]] as const).map(([height, width]) => ({ width, prepared: prepare(items, { zones, now: NOW, room: ROOMS[height], measure }) }));
  const viewAt = (secPerPx: number, back: number, width: number): View => ({ center: add(NOW, -back * secPerPx), secPerPx, width });
  function* zooms(step: number) {
    for (let zoom = 0.001 / 40; zoom <= 2.7e15; zoom *= step) yield zoom;
  }
  const look = (prepared: Prepared, zoom: number, back: number, width: number) => layout(prepared, viewAt(zoom, back, width), NOW).marks;

  test("no two names in a lane touch at any zoom, and none is larger or smaller than the limits", () => {
    let pairs = 0;
    for (const { width, prepared } of everything) {
      for (const zoom of zooms(1.07)) {
        for (const back of [0, 0.4 * width, 3 * width]) {
          const lanes = new Map<number, { from: number; to: number }[]>();
          for (const { y, left, right, name, touch } of look(prepared, zoom, back, width)) {
            // Beside the words for how many more there are names move, and fade as they meet.
            if (touch) continue;
            if (name && !(name.size >= SMALLEST * SWELLS_FROM - 1e-9 && name.size <= LARGEST * MOST_PASSING + 1e-9)) throw new Error(`size ${name.size}`);
            const one = { from: Math.min(left, name?.left ?? left), to: Math.max(right, name ? name.left + name.width : right) };
            for (const other of lanes.get(y) ?? []) {
              pairs++;
              if (one.from < other.to - 1e-6 && other.from < one.to - 1e-6 && one.to > 0 && one.from < width && other.to > 0 && other.from < width) throw new Error(`two meet at ${zoom}`);
            }
            lanes.set(y, [...(lanes.get(y) ?? []), one]);
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(1000);
  });

  // Alex: "it takes too long to kick in". A zoom by 1.2 is the first 20 px or so of a slide.
  const MINUTE = 60;
  const DAY = 86_400;
  const isSeen = ({ name, opacity }: Mark, width: number) => name !== null && opacity * name.opacity >= 0.15 && name.left < width && name.left + name.width > 0;
  /** Over every name on the screen while this much is across a phone: how many there are, and the shares that stand still for a zoom by 1.2, and that can be read. */
  const lookOver = (lives: readonly { width: number; prepared: Prepared }[], from: number, to: number) => {
    let [seen, still, readable] = [0, 0, 0];
    for (const { width, prepared } of lives) {
      for (let across = from; across < to; across *= 1.12) {
        const zoom = across / PHONE_PX;
        for (const back of [0, 0.4, 1.2, 4]) {
          const center = add(NOW, -back * across);
          const closer = new Map(layout(prepared, { center, secPerPx: zoom / 1.2, width }, NOW).marks.map((mark) => [mark.item.id, mark]));
          for (const mark of layout(prepared, { center, secPerPx: zoom, width }, NOW).marks) {
            const next = closer.get(mark.item.id)?.name;
            if (!isSeen(mark, width) || !next) continue;
            seen++;
            still += Number(next.size / mark.name!.size < 1.03);
            readable += Number(mark.name!.size * 13 >= 10);
          }
        }
      }
    }
    return { seen, still: still / seen, readable: readable / seen };
  };
  const few = [
    span("Living by the lake", on(2017, 8), "ongoing"), span("With Sam", on(2023, 6), "ongoing"), span("Learning Portuguese", "unknown", "ongoing"), span("Growing up in Alder Bay", on(1990), on(2008, 8)),
    span("Two weeks in Porto", on(2026, 6, 3), on(2026, 6, 17)), span("Home for the holidays", on(2026, 12, 22), "ongoing"), event("Learned to swim", on(1999)),
    event("Coffee on the step", on(2026, 12, 27, 6)), event("The ferry", on(2026, 12, 25, 18)), event("Rain all day", on(2026, 12, 23)), event("First frost", on(2026, 12, 18)), event("Night swim", on(2026, 11, 20)),
  ];
  const lives = {
    full: everything,
    few: ([[844, 390], [390, 844], [375, 667]] as const).map(([height, width]) => ({ width, prepared: prepare([...few, ...historyItems], { zones, now: NOW, room: ROOMS[height], measure }) })),
  };

  test("the number for a life is as large when all of it is from one trip", () => {
    const trip = Array.from({ length: 12 }, (_, i) => event(`Seen ${i}`, on(2026, 12, 1 + (i % 3), i)));
    const spread = Array.from({ length: 12 }, (_, i) => event(`Seen ${i}`, on(1996 + 2 * i)));
    const sizes = [trip, spread].map((life) => {
      const prepared = prepare(life, { zones, now: NOW, room: ROOMS[844], measure });
      return [LIFE_GATHERS, 300 * LIFE_GATHERS].map((zoom) => {
        const { groups } = layout(prepared, viewAt(zoom, 0, 390), NOW);
        expect(groups.map(({ count }) => count)).toEqual([12]);
        return groups[0].size;
      });
    });
    for (const [near, far] of sizes) {
      expect(near).toBeCloseTo(LARGEST_NUMBER, 6);
      expect(far).toBeCloseTo(SMALLEST, 6);
    }
  });

  test("at home there is only the running line, and nothing that stands still", () => {
    for (const { width, prepared } of [...lives.full, ...lives.few]) {
      for (const zoom of zooms(1.1)) {
        if (zoom < 6.5 / PHONE_PX || zoom > (20 * MINUTE) / PHONE_PX) continue;
        expect(layout(prepared, viewAt(zoom, 0, width), NOW)).toMatchObject({ marks: [], groups: [], more: null });
      }
    }
  });

  test("with 20 minutes to an hour across there is hardly a name, and none that is held at the edge", () => {
    for (const { width, prepared } of [...lives.full, ...lives.few]) {
      for (let across = 20 * MINUTE; across < 60 * MINUTE; across *= 1.05) {
        const { marks } = layout(prepared, viewAt(across / PHONE_PX, 0, width), NOW);
        expect(marks.filter((mark) => isSeen(mark, width) && mark.left < 0)).toEqual([]);
      }
    }
  });

  // Every name counts, also one that is held at the edge. The moments that one has been close to for long are as large as they get, and in a day or two there is little else.
  test.each([
    ["an hour to a day", 60 * MINUTE, DAY, 0.6, 1],
    ["a day to 3 days", DAY, 3 * DAY, 0.4, 0.5],
    ["3 days to 2 weeks", 3 * DAY, 14 * DAY, 0.35, 0.5],
    ["2 weeks to 2 months", 14 * DAY, 60 * DAY, 0.2, 0.3],
    ["2 to 6 months", 60 * DAY, YEAR_SECONDS / 2, 0.1, 0.25],
    ["6 months to 2 years", YEAR_SECONDS / 2, 2 * YEAR_SECONDS, 0.05, 0.1],
    ["2 to 10 years", 2 * YEAR_SECONDS, 10 * YEAR_SECONDS, 0.05, 0.1],
    ["10 to 50 years", 10 * YEAR_SECONDS, 50 * YEAR_SECONDS, 0.05, 0.05],
    ["50 to 300 years", 50 * YEAR_SECONDS, 300 * YEAR_SECONDS, 0.05, 0.05],
    ["300 to 3,000 years", 300 * YEAR_SECONDS, 3000 * YEAR_SECONDS, 0.12, 0.12],
    ["3,000 to 100,000 years", 3000 * YEAR_SECONDS, 1e5 * YEAR_SECONDS, 0.2, 0.2],
    ["100,000 to 10 million years", 1e5 * YEAR_SECONDS, 1e7 * YEAR_SECONDS, 0.25, 0.25],
    ["10 million to a billion years", 1e7 * YEAR_SECONDS, 1e9 * YEAR_SECONDS, 0.2, 0.2],
    ["a billion years to all of time", 1e9 * YEAR_SECONDS, 14e9 * YEAR_SECONDS, 0.1, 0.1],
  ] as const)("with %s across, names grow from the first bit of a zoom", (_, from, to, full, sparse) => {
    for (const [life, most] of [[lives.full, full], [lives.few, sparse]] as const) {
      const { seen, still, readable } = lookOver(life, from, to);
      expect(seen).toBeGreaterThan(20);
      expect(still).toBeLessThanOrEqual(most);
      // And yet most can be read where the zoom rests.
      expect(readable).toBeGreaterThan(0.5);
    }
  });

  /** The most that a size can change in one step, while it swells. */
  const MOST = STEP ** (FIRST_RATE + (1 / SWELLS_FROM - 1) / Math.log(SWELL_ZOOM));
  test("a name only grows on the way in, until it is gone, little by little, in one lane, and is the same size wherever one looks from", () => {
    for (const { width, prepared } of everything) {
      let before = new Map<string, { size: number; name: number; lane: number }>();
      for (const zoom of zooms(STEP)) {
        const now = new Map(look(prepared, zoom, 0.4 * width, width).map(({ item, size, name, lane }) => [item.id, { size, name: name?.size ?? 0, lane }]));
        for (const { item, size } of look(prepared, zoom, 1.1 * width, width)) if (now.has(item.id)) expect(size).toBe(now.get(item.id)!.size);
        for (const [id, { size, name, lane }] of now) {
          const closer = before.get(id);
          if (!closer) continue;
          if (closer.lane !== lane) throw new Error(`${id} changed lanes`);
          for (const [a, b] of [[closer.size, size], [closer.name, name]]) {
            if (a && b && (b > a + 1e-9 || a / b > MOST)) throw new Error(`${id} went from ${a} to ${b} at ${zoom}`);
          }
        }
        before = now;
      }
    }
  });
});
