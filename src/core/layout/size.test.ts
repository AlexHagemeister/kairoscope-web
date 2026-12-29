import { describe, expect, test } from "bun:test";
import { add, type View } from "../time";
import { layout, prepare, type Prepared } from "./index";
import { historyItems, inventedLife, measure, NOW, ROOMS, zones } from "./invented-life.fixture";
import { fittedAt, largestOf, ofMoment, sizeAt, statureOf } from "./size";
import { FADE_ZOOM, GROWS_LESS, GROWS_MORE, GROWTH } from "./tuning";

const GROWTHS = [["the default", GROWTH], ["more", GROWS_MORE], ["less", GROWS_LESS]] as const;
const STEP = 1.02;

describe.each(GROWTHS)("%s", (_, growth) => {
  /** Windows from the shortest there is to one from a day to all of time, of what stands at one place and of what is held at the edge. */
  const windows = [3, 20, 1e3, 1e8].flatMap((factor) => [0, 1e-3, 1, 50].flatMap((grown) => [0, 1e4].flatMap((wide) => [false, true].map((isOwnSpan) =>
    ({ showing: { from: 100 * factor, gone: 100 }, stature: { grown: 100 * grown, wide, isOwnSpan } })))));

  test("things only grow as one goes closer, and are never smaller or larger than the limits", () => {
    for (const { showing, stature } of windows) {
      const most = stature.isOwnSpan ? growth.largestSpan : growth.largest;
      let before = 0;
      for (let zoom = showing.from; zoom > showing.gone; zoom /= STEP) {
        const size = sizeAt(zoom, showing, stature, growth);
        expect(size).toBeGreaterThanOrEqual(before - 1e-12);
        expect(size).toBeLessThanOrEqual(fittedAt(zoom, showing, stature, growth) + 1e-12);
        expect(size).toBeLessThanOrEqual((zoom >= showing.gone * FADE_ZOOM || stature.wide > 0 ? most : largestOf(growth)) + 1e-9);
        before = size;
      }
      expect(sizeAt(showing.from, showing, stature, growth)).toBeCloseTo(growth.smallest * growth.swells, 9);
      expect(sizeAt(showing.from / FADE_ZOOM, showing, stature, growth)).toBeGreaterThanOrEqual(growth.smallest - 1e-9);
    }
  });

  // Lanes rest on this: two that stand apart where one of them comes in stand apart from there on.
  test("what they are fitted for grows more slowly than the room between them", () => {
    for (const { showing, stature } of windows) {
      for (let zoom = showing.from; zoom > showing.gone; zoom /= STEP) {
        expect(fittedAt(zoom / STEP, showing, stature, growth) / fittedAt(zoom, showing, stature, growth)).toBeLessThan(STEP);
      }
    }
  });
});

test("something keeps growing for as long as it is in scale", () => {
  const size = (zoom: number) => sizeAt(zoom, { from: 1e4, gone: 0 }, ofMoment(1), GROWTH);
  for (let zoom = 1e4; zoom > Math.E; zoom /= Math.E) expect(size(zoom / Math.E) / size(zoom)).toBeGreaterThan(1.02);
  expect(size(1e-6)).toBe(GROWTH.largest);
});

test("history is largest at 30 screens, and a person's own once it gives way", () => {
  const of = (kind: "own" | "history", end: null | "ongoing" | "unknown") => statureOf({ id: "", kind, name: "", timing: { start: "unknown", end } }, 390).grown ** -1;
  expect([of("history", null), of("own", null), of("own", "ongoing"), of("own", "unknown")].map(Math.round)).toEqual([30, 2, 3, 6]);
});

test("a name that is held at the edge does not grow as it leaves, and one that is passed by does", () => {
  const leaving = (length: number) => {
    const stature = statureOf({ id: "", kind: "history", name: "", timing: { start: "unknown", end: null } }, length);
    const size = (zoom: number) => sizeAt(zoom, { from: 1e9, gone: 1 }, stature, GROWTH);
    return size(1.01) / size(FADE_ZOOM);
  };
  expect(leaving(30 * 390)).toBeLessThan(1.02);
  expect(leaving(10)).toBeGreaterThan(1.15);
});

/** By the screen's height, what history has no room for at any zoom. Before names grew it was the same. Shorten these when you can. */
const ONE_LANE = ["hydrogen-nuclei", "matter-remains", "antimatter-burns", "clear-space", "solar-system", "moon-forms", "soft-bodied-life", "neanderthals", "blombos", "australia", "dogs", "green-sahara", "holocene", "gobekli-tepe", "bantu", "wheel", "caral", "indus-cities", "alphabet", "confucius", "teotihuacan", "roman-empire", "maya-cities", "great-zimbabwe", "machu-picchu", "atlantic-slave-trade", "influenza", "holocaust", "china-famine", "rwanda", "space-station"];
const THREE_LANES = ["green-sahara", "bantu", "indus-cities", "teotihuacan", "machu-picchu", "space-station"];
const NO_ROOM: Record<string, readonly string[]> = { 844: ["bantu", "indus-cities", "space-station"], 667: THREE_LANES, 664: THREE_LANES };

test.each(GROWTHS)("every other piece of history shows at some zoom on every screen, %s", (_, growth) => {
  for (const [height, room] of Object.entries(ROOMS)) {
    const { history } = prepare(historyItems, { zones, now: NOW, room, measure, growth });
    const shown = new Set(history.map(({ item }) => item.id));
    const missing = historyItems.map(({ id }) => id).filter((id) => !shown.has(id) && !(NO_ROOM[height] ?? ONE_LANE).includes(id));
    expect({ height, missing }).toEqual({ height, missing: [] });
  }
});

describe.each(GROWTHS)("on the line, %s", (_, growth) => {
  const items = [...inventedLife(300), ...historyItems];
  const everything = ([[844, 390], [390, 844], [375, 667]] as const).map(([height, width]) => ({ width, prepared: prepare(items, { zones, now: NOW, room: ROOMS[height], measure, growth }) }));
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
            if (name && !(name.size >= growth.smallest * growth.swells - 1e-9 && name.size <= largestOf(growth) + 1e-9)) throw new Error(`size ${name.size}`);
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

  /** The most that a size can change in one step, while it swells. */
  const MOST = STEP ** (1 + (1 / growth.swells - 1) / Math.log(FADE_ZOOM));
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
