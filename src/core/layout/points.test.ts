// What Alex said yes to on 2026-12-31: spans over the line, and moments hanging under it from their own points.
import { describe, expect, test } from "bun:test";
import { add, diffSeconds, earliest, labelBaseline, tickReach, type View } from "../time";
import { hits, layout, moreItems, prepare, riseAt, type Item, type Picture, type Prepared, type Room } from "./index";
import { event, historyItems, inventedLife, measure, NOW, on, random, ROOMS, span, zones } from "./invented-life.fixture";
import { DOT_PX, LARGEST } from "./tuning";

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

test("a life of spans alone is one stretch over the dates from very far out, and a finger finds it", () => {
  const prepared = make(Array.from({ length: 6 }, (_, i) => span(`Trip ${i}`, on(2005 + i, 1), on(2005 + i, 2))));
  for (const further of [1, 2, 4]) {
    const zoom = prepared.gathers * further;
    const l = layout(prepared, viewAt(zoom, 30), NOW);
    expect([l.marks, l.more, further === 1 || l.rise === 0]).toEqual([[], null, true]);
    expect(l.life!.opacity).toBe(1);
    expect(hits(l, l.life!.left, l.life!.y)).toEqual([{ life: true }]);
  }
  // Closer in they are themselves, and further out all of it is as good as now.
  for (const zoom of [prepared.gathers / 2, 900 * YEAR]) expect(layout(prepared, viewAt(zoom, 30), NOW).life).toBeNull();
  expect(make([event("Alone", on(2020))]).life).toBeNull();
});

test("no room is kept over the line for lanes that nothing is in", () => {
  expect(make([span("Home", on(2010), on(2014))]).rows.own.length).toBe(1);
  expect(make([event("Alone", on(2020))]).held).toEqual([null]);
});

test("every span can be found: at some zoom a finger on it, or on the words that count it, finds it", () => {
  for (const room of [ROOMS[844], ROOMS[568], ROOMS[402]]) {
    const prepared = make(life, room);
    const open = Array.from({ length: 50 }, (_, i) => 20 * 1.45 ** i);
    for (const { item, from, to } of prepared.own.filter((entry) => !isMoment(entry.item))) {
      const middle = -diffSeconds(from, NOW) - Math.max(0, diffSeconds(earliest(to, NOW), from)) / 2;
      const isFound = open.some((zoom) => {
        const view = viewAt(zoom, Math.max(0, middle) / zoom);
        const l = layout(prepared, view, NOW);
        return l.marks.some((mark) => mark.item.id === item.id && mark.opacity > 0.3) || ((l.more?.opacity ?? 0) > 0.3 && moreItems(prepared, view, NOW).some(({ id }) => id === item.id));
      });
      if (!isFound) throw new Error(`${item.name} is nowhere, ${room.height}`);
    }
  }
});

test("a moment's name is never read twice, and one is gone before the other comes", () => {
  const prepared = make(life, ROOMS[844], photos);
  let [hung, under] = [0, 0];
  for (const back of [1, 4, 9]) for (let zoom = YEAR / 4; zoom > 60; zoom /= 1.02) {
    const l = layout(prepared, viewAt(zoom, (back * YEAR) / zoom), NOW);
    const named = new Set(l.stacks.flatMap(({ name, sheets: [top] }) => (name ? [top.picture.entryId] : [])));
    under += named.size;
    for (const { item, opacity } of l.hangs) {
      hung++;
      if (named.has(item.id)) throw new Error(`${item.name} is there twice at ${zoom}, at ${opacity}`);
    }
  }
  expect(Math.min(hung, under)).toBeGreaterThan(50);
});

test("no name runs into another or has a hair through it, at any zoom, and none passes now by more than the dot does", () => {
  for (const [room, width] of [[ROOMS[844], 390], [ROOMS[568], 320], [ROOMS[402], 874]] as const) {
    const prepared = make(life, room, photos);
    let pairs = 0;
    for (let zoom = 30 * YEAR; zoom > 1e-3; zoom /= 1.05) for (const back of [0, 120, YEAR / zoom, (12 * YEAR) / zoom]) {
      const { hangs, stacks } = layout(prepared, viewAt(zoom, back, width), NOW);
      for (const a of hangs) {
        if (a.left + a.width > width / 2 + back + DOT_PX + 1e-6) throw new Error(`${a.item.name} passes now at ${zoom}`);
        for (const b of hangs) {
          if (a === b) continue;
          pairs++;
          // One that moved in from the edge of the screen has faded as far as the other shows.
          const share = a.opacity + b.opacity;
          if (b.depth === a.depth && a.left < b.left + b.width && b.left < a.left + a.width && share > 1.01) throw new Error(`${a.item.name} on ${b.item.name} at ${zoom}`);
          if (b.depth > a.depth && b.hair > 0 && b.x > a.left && b.x < a.left + a.width && share > 1.01) throw new Error(`a hair through ${a.item.name} at ${zoom}`);
        }
        for (const { x, hair } of stacks) if (hair > 0 && a.opacity > 0.5 && x > a.left && x < a.left + a.width) throw new Error(`a photo's hair through ${a.item.name} at ${zoom}`);
      }
    }
    expect(pairs).toBeGreaterThan(100);
  }
});

test("down from the line: the ticks, the names, the photos with theirs, all on the screen. Up: the dates, the spans, history", () => {
  for (const room of Object.values(ROOMS)) {
    const { rows: { own, history, names, pictures, more } } = make(life, room, photos);
    expect(names[0] - 11 * LARGEST).toBeGreaterThan(tickReach(1, room.height));
    if (pictures) {
      expect(pictures.y - pictures.size / 2).toBeGreaterThanOrEqual(names.at(-1)! + 8);
      expect(pictures.name + 4).toBeLessThanOrEqual(room.height / 2 - room.bottom);
    }
    expect(-own[0]).toBeGreaterThan(-labelBaseline(1, room.height) + 11);
    expect(history[0]).toBe(own[0]);
    // Held sideways it reaches up beside the words there, and its names keep clear of them.
    if (history.length > 1) expect(-history.at(-1)! + 18).toBeLessThanOrEqual(room.height / 2 - room.top + 1e-6);
    // On the lowest screens the way back stands where the last lane ends, so the words are at the foot.
    expect(more).toBe(room.height < 375 ? pictures!.name : own.at(-1)! - 7);
  }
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
