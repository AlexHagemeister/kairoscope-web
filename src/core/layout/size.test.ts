import { describe, expect, test } from "bun:test";
import { add, type View } from "../time";
import { layout, prepare, type Prepared } from "./index";
import { historyItems, inventedLife, measure, NOW, ROOMS, zones } from "./invented-life.fixture";
import { grownAt, largestOf, sizeAt } from "./size";
import { FADE_ZOOM, GROWS_LESS, GROWS_MORE, GROWTH } from "./tuning";

const GROWTHS = [["the default", GROWTH], ["more", GROWS_MORE], ["less", GROWS_LESS]] as const;
const STEP = 1.02;

describe.each(GROWTHS)("%s", (_, growth) => {
  /** Windows from the shortest there is to one from a day to all of time. */
  const windows = [3, 20, 1e3, 1e8].flatMap((factor) => [0, 1e-3, 1, 50].map((grown) => ({ from: 100 * factor, grown: 100 * grown, gone: 100 })));

  test("things only grow as one goes closer, and are never smaller or larger than the limits", () => {
    for (const growing of windows) {
      let before = 0;
      for (let zoom = growing.from; zoom > growing.gone; zoom /= STEP) {
        const size = sizeAt(zoom, growing, growth);
        expect(size).toBeGreaterThanOrEqual(before);
        expect(size).toBeGreaterThanOrEqual(growth.smallest);
        expect(size).toBeLessThanOrEqual(zoom >= growing.gone * FADE_ZOOM ? growth.largest + 1e-9 : largestOf(growth) + 1e-9);
        before = size;
      }
      expect(sizeAt(growing.from, growing, growth)).toBeCloseTo(growth.smallest * (growing.from < growing.gone * FADE_ZOOM ? growth.passing : 1), 9);
    }
  });

  // Lanes rest on this: two that stand apart where one of them comes in stand apart from there on.
  test("they grow more slowly than the room between them", () => {
    for (const growing of windows) {
      for (let zoom = growing.from; zoom > growing.gone; zoom /= STEP) {
        expect(sizeAt(zoom / STEP, growing, growth) / sizeAt(zoom, growing, growth)).toBeLessThan(STEP);
      }
    }
  });
});

test("something keeps growing for as long as it is in scale", () => {
  const span = { from: 1e4, grown: 1, gone: 0 };
  for (let zoom = 1e4; zoom > Math.E; zoom /= Math.E) expect(sizeAt(zoom / Math.E, span, GROWTH) / sizeAt(zoom, span, GROWTH)).toBeGreaterThan(1.02);
  expect(sizeAt(1e-6, span, GROWTH)).toBe(GROWTH.largest);
});

test("history is largest at 30 screens, and a person's own once it gives way", () => {
  const of = (kind: "own" | "history", end: null | "ongoing" | "unknown") => grownAt({ id: "", kind, name: "", timing: { start: "unknown", end } }, 390) ** -1;
  expect([of("history", null), of("own", null), of("own", "ongoing"), of("own", "unknown")].map(Math.round)).toEqual([30, 2, 3, 6]);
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
            if (name && !(name.size >= growth.smallest && name.size <= largestOf(growth) + 1e-9)) throw new Error(`size ${name.size}`);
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
            if (a && b && (b > a + 1e-9 || a / b > STEP)) throw new Error(`${id} went from ${a} to ${b} at ${zoom}`);
          }
        }
        before = now;
      }
    }
  });
});
