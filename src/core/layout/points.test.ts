// What Alex said yes to on 2026-12-31: spans over the line, and moments hanging under it from their own points.
import { describe, expect, test } from "bun:test";
import { add, type View } from "../time";
import { hits, layout, openDash, prepare, riseAt, type Item, type Picture, type Prepared, type Room } from "./index";
import { event, historyItems, inventedLife, measure, NOW, on, random, ROOMS, span, zones } from "./invented-life.fixture";

const YEAR = 31_556_952;
const make = (items: readonly Item[], room: Room = ROOMS[844], photos: readonly Picture[] = []) => prepare(items, { zones, now: NOW, room, measure, photos });
const viewAt = (secPerPx: number, back = 0, width = 390): View => ({ center: add(NOW, -back * secPerPx), secPerPx, width });
const life = inventedLife(400);
const next = random(5);
const photos = Array.from({ length: 120 }, (_, i): Picture => ({ id: `p${i}`, entryId: life[Math.floor(next() * life.length)].id, place: i, ratio: 1 }));
const isMoment = ({ timing }: Item) => timing.end === null;

test("every moment has a name that can be found, by itself or with what no zoom parts from it", () => {
  const same = [...Array.from({ length: 5 }, (_, i) => event(`At nine, ${i}`, on(2026, 12, 20, 9, 15))), ...Array.from({ length: 4 }, (_, i) => event(`In 1994, ${i}`, on(1994))), event("Snow", on(2026, 12, 20)), event("At noon", on(2026, 12, 20, 12))];
  for (const room of Object.values(ROOMS)) {
    const items = [...life, ...same];
    const { own } = make(items, room);
    const said = new Set(own.flatMap(({ item, also, place }) => (place ? [item.id, ...also.map(({ id }) => id)] : [])));
    expect(items.filter((item) => isMoment(item) && !said.has(item.id)).map(({ name }) => name)).toEqual([]);
  }
});

test("a finger on that name means all it speaks for", () => {
  const twins = [event("One", on(2020, 5, 4, 9, 15)), event("Two", on(2020, 5, 4, 9, 15)), event("Three", on(2020, 5, 4, 9, 15))];
  const l = layout(make(twins), viewAt(YEAR / 100, 660), NOW);
  const [name] = l.hangs;
  expect([l.hangs.length, name.text]).toEqual([1, "One and 2 more"]);
  expect(hits(l, name.x, name.y - 4)).toEqual([{ hang: name }]);
  // Its point is a part of the line, where a tap adds.
  expect(hits(l, name.x, 0)).toEqual([]);
});

test("travel changes no name's depth, size, or strength", () => {
  const prepared = make(life, ROOMS[844], photos);
  for (const zoom of [YEAR / 390, YEAR / 40, YEAR / 2000]) {
    const seen = new Map<string, string>();
    for (let back = 0; back < 1200; back += 37) for (const { item, x, depth, size, opacity, left, width } of layout(prepared, viewAt(zoom, back), NOW).hangs) {
      if (left < 20 || left + width > 370) continue;
      const is = [depth, size.toFixed(4), opacity.toFixed(3), (x - left).toFixed(2)].join();
      if ((seen.get(item.id) ?? is) !== is) throw new Error(`${item.name}: ${seen.get(item.id)} became ${is} at ${zoom}`);
      seen.set(item.id, is);
    }
    expect(seen.size).toBeGreaterThan(0);
  }
});

test("in a slow zoom a name that came stays at its depth, and nothing switches", () => {
  const prepared = make(life, ROOMS[844], photos);
  let before = new Map<string, { opacity: number; depth: number }>();
  for (let zoom = YEAR / 4; zoom > 60; zoom /= 1.004) {
    const after: typeof before = new Map(layout(prepared, viewAt(zoom, (2 * YEAR) / zoom), NOW).hangs.filter(({ left, width }) => left > 0 && left + width < 390).map((hang) => [hang.item.id, hang]));
    for (const [id, is] of after) {
      const was = before.get(id);
      if (was && (was.depth !== is.depth || Math.abs(was.opacity - is.opacity) > 0.12)) throw new Error(`${id} jumped at ${zoom}: ${was.opacity} to ${is.opacity}`);
    }
    before = after;
  }
});

describe("history", () => {
  const past = make(historyItems);
  const world = (prepared: Prepared | null, zoom: number) => layout(past, viewAt(zoom, 100), NOW, prepared ? layout(prepared, viewAt(zoom, 100), NOW).rise : 0).marks;
  test("is where it was for someone with no spans", () => {
    const few = make([event("Alone", on(2020))]);
    for (let zoom = 1; zoom < 1e12; zoom *= 1.7) expect(world(few, zoom)).toEqual(world(null, zoom));
  });
  test("stands over every span there is, rises and sinks once, little by little", () => {
    const prepared = make(life);
    let [was, turns, way] = [0, 0, 1];
    for (let zoom = 1; zoom < 1e12; zoom *= 1.01) {
      const rise = riseAt(prepared.held, zoom);
      if (Math.abs(rise - was) > 4) throw new Error(`it hops by ${rise - was} at ${zoom}`);
      if (Math.sign(rise - was) === -way) [turns, way] = [turns + 1, -way];
      was = rise;
      const spans = layout(prepared, viewAt(zoom, 100), NOW).marks.map(({ y }) => y);
      const nearest = Math.max(...world(prepared, zoom).map(({ y }) => y));
      if (spans.length > 0 && nearest > Math.min(...spans) - 27) throw new Error(`history is among the spans at ${zoom}`);
    }
    expect([turns, was]).toEqual([1, 0]);
  });
});

test("a span too short for a lane is a dash over the dates, and a finger on it leads to it", () => {
  const spans = Array.from({ length: 6 }, (_, i) => span(`Trip ${i}`, on(2015, 1 + i), on(2015, 2 + i)));
  const prepared = make(spans);
  const view = viewAt(YEAR / 3, 30);
  const l = layout(prepared, view, NOW);
  expect(l.hangs).toEqual([]);
  expect(l.dashes.length).toBe(1);
  const [dash] = l.dashes;
  expect([dash.y < 0, hits(l, dash.left, dash.y)]).toEqual([true, [{ dash }]]);
  expect("gaze" in openDash(prepared, dash, view, NOW)).toBe(true);
});

test("two things ten milliseconds apart hang apart, a year is a soft stretch with no hair, and nothing stands after now", () => {
  const at = (ms: number): Item => ({ ...event(`At ${ms}`, on(2026, 12, 27)), timing: { start: { v: 1, from: { year: 2026, month: 12, day: 27, hour: 12, minute: 0, second: 0, ms }, about: false }, end: null } } as Item);
  const two = make([at(100), at(110)]);
  const { hangs: [a, b] } = layout(two, { center: two.own[0].anchor, secPerPx: 1e-4, width: 390 }, NOW);
  expect(b.x - a.x).toBeCloseTo(100, 3);
  const [year] = layout(make([event("Learned to swim", on(1994))]), viewAt(YEAR / 200, 32.5 * 200), NOW).hangs;
  const { specks: [stretch] } = layout(make([event("Learned to swim", on(1994))]), viewAt(YEAR / 200, 32.5 * 200), NOW);
  expect([year.hair, Math.round(stretch.width)]).toEqual([0, 200]);
  const { specks: [later], hangs: [name] } = layout(make([event("Tonight", on(2026, 12, 27, 23))]), viewAt(60), NOW);
  expect([later.x <= 195, name.left + name.width <= 201]).toEqual([true, true]);
});
