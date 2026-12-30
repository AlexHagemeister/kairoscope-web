import { describe, expect, test } from "bun:test";
import { add, YEAR_SECONDS, type View } from "../time";
import { layout, prepare, type Mark, type Prepared } from "./index";
import { historyItems, inventedLife, measure, NOW, ROOMS, zones } from "./invented-life.fixture";
import { fittedAt, growsFor, mostOf, sizeAt } from "./size";
import { FIRST_RATE, LARGEST, LARGEST_SPAN, LAST_RATE, SMALLEST, SWELL_ZOOM, SWELLS_FROM } from "./tuning";

const STEP = 1.02;
const FROM = 1e6;

describe.each([LARGEST, LARGEST_SPAN])("what grows to %d", (most) => {
  /** How much of the zoom its size takes on, there. */
  const rateAt = (zoom: number) => Math.log(sizeAt(zoom / 1.001, FROM, most) / sizeAt(zoom, FROM, most)) / Math.log(1.001);

  test("it begins as a speck and grows without a stop until it is as large as it gets", () => {
    expect(sizeAt(FROM, FROM, most)).toBeCloseTo(SMALLEST * SWELLS_FROM, 9);
    const grown = FROM / Math.exp(growsFor(most));
    for (let zoom = FROM / 1.0001; zoom > grown * 1.01; zoom /= STEP) expect(rateAt(zoom)).toBeGreaterThan(LAST_RATE - 1e-3);
    expect(sizeAt(grown, FROM, most)).toBeCloseTo(most, 9);
    expect(sizeAt(1e-6, FROM, most)).toBeCloseTo(most, 9);
  });

  test("that takes a factor of more than 15 in zoom", () => {
    expect(Math.exp(growsFor(most))).toBeGreaterThan(15);
  });

  // Lanes rest on this: two that stand apart where one of them comes in stand apart from there on.
  test("what it is fitted for grows more slowly than the room between things, and it is never larger", () => {
    for (let zoom = FROM; zoom > 1; zoom /= STEP) {
      expect(fittedAt(zoom / STEP, FROM, most) / fittedAt(zoom, FROM, most)).toBeLessThan(STEP);
      expect(sizeAt(zoom, FROM, most)).toBeLessThanOrEqual(fittedAt(zoom, FROM, most) + 1e-12);
    }
  });
});

test("a span stops growing sooner than a moment, since its name is held at the edge", () => {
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
            // Beside the buttons in the corners names move, and fade as they meet.
            if (touch) continue;
            if (name && !(name.size >= SMALLEST * SWELLS_FROM - 1e-9 && name.size <= LARGEST + 1e-9)) throw new Error(`size ${name.size}`);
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
  test("from the first bit of a zoom, nearly every name on the screen that is not held at its edge visibly grows", () => {
    const isSeen = ({ name, opacity }: Mark, width: number) => name !== null && opacity * name.opacity >= 0.15 && name.left < width && name.left + name.width > 0;
    let [seen, still, readable] = [0, 0, 0];
    for (const { width, prepared } of everything) {
      for (let zoom = (30 * 86400) / 390; zoom < (14e9 * YEAR_SECONDS) / 390; zoom *= 1.35) {
        for (const back of [0.4, 1.2, 4]) {
          const center = add(NOW, -back * 390 * zoom);
          const closer = new Map(layout(prepared, { center, secPerPx: zoom / 1.2, width }, NOW).marks.map((mark) => [mark.item.id, mark]));
          for (const mark of layout(prepared, { center, secPerPx: zoom, width }, NOW).marks) {
            const next = closer.get(mark.item.id)?.name;
            if (!isSeen(mark, width) || mark.left < 0 || !next) continue;
            seen++;
            still += Number(next.size / mark.name!.size < 1.03);
            readable += Number(mark.name!.size * 13 >= 10);
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(1000);
    // It was 0.7 when names grew slowly.
    expect(still / seen).toBeLessThan(0.1);
    // And yet most can be read where the zoom rests.
    expect(readable / seen).toBeGreaterThan(0.6);
  });

  /** The most that a size can change in one step, while it swells. */
  const MOST = STEP ** (FIRST_RATE + (1 / SWELLS_FROM - 1) / Math.log(SWELL_ZOOM));
  test("a name only grows on the way in, little by little, in one lane, and is the same size wherever one looks from", () => {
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
