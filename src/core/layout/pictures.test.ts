import { describe, expect, test } from "bun:test";
import { add, diffSeconds, fromUnixMs, type GivenDate, type Moment, type View } from "../time";
import { hits, layout, pack, picturesIn, prepare, unpack, type Item, type Picture, type Prepared, type Stack } from "./index";
import { around, event, inventedLife, measure, NOW, on, random, ROOM, span, zones } from "./invented-life.fixture";
import { FADE_ZOOM, LANE_PX, MOST_PICTURE_PX, NAME_RISE_PX, PICTURE_PX, RING_PX, SHEETS } from "./tuning";

const WIDTH = 390;
const YEAR = 31_556_952;
const DAY = 86_400;

/** The room the app measures on each of these phones. */
const ROOMS = {
  844: ROOM,
  667: { ...ROOM, height: 667, top: 134, bottom: 82 },
  664: { ...ROOM, height: 664, top: 134, bottom: 82 },
} as const;
const prepareAt = (room: typeof ROOM, items: Item[], photos: Picture[], now = NOW) => prepare(items, { zones, now, room, measure, photos });
const viewAt = (secPerPx: number, back = 0, now = NOW, width = WIDTH): View => ({ center: add(now, -back * secPerPx), secPerPx, width });
function* zooms(step: number, from = 0.001 / 40, to = 1e13) {
  for (let zoom = from; zoom <= to; zoom *= step) yield zoom;
}

const second = (at: Date): GivenDate => ({
  v: 1, about: false,
  from: { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate(), hour: at.getUTCHours(), minute: at.getUTCMinutes(), second: at.getUTCSeconds() },
});
let made = 0;
const photo = (of: Item, taken?: GivenDate | Date, ratio = 4 / 3): Picture =>
  ({ id: `p${made++}`, entryId: of.id, place: made, ratio, ...(taken && { taken: taken instanceof Date ? second(taken) : taken }) });

/** Photos on a made-up life: a trip with many, moments with a few, scans with no date, and some that say something else. */
function album(items: readonly Item[], count: number, seed = 1): Picture[] {
  const next = random(seed);
  const photos: Picture[] = [];
  while (photos.length < count) {
    const item = items[Math.floor(next() * items.length)];
    const { start, end } = item.timing;
    const many = 1 + Math.floor((end === null ? 5 : 30) * next());
    for (let i = 0; i < many; i++) {
      const ratio = [4 / 3, 3 / 4, 1, 16 / 9, 6, 1 / 6][Math.floor(next() * 6)];
      if (next() < 0.25 || start === "unknown" || !("from" in start)) photos.push(photo(item, undefined, ratio));
      else {
        const { year, month = 1 + Math.floor(12 * next()), day = 1 + Math.floor(28 * next()), hour = Math.floor(24 * next()) } = start.from;
        const later = end === null ? 0 : next() * 400;
        photos.push(photo(item, new Date(Date.UTC(year, month - 1, day, hour, Math.floor(60 * next())) + later * DAY * 1000), ratio));
      }
    }
  }
  return photos.slice(0, count);
}

const life = inventedLife(300);
const photos = album(life, 300);
const LIVES: [string, Item[], Picture[]][] = [
  ["a full life", life, photos],
  ["a few", life.slice(0, 40), album(life.slice(0, 40), 12, 5)],
  ["many", inventedLife(200, 3), album(inventedLife(200, 3), 1500, 9)],
];

const edges = ({ x, sheets: [{ width }] }: Stack) => [x - width / 2, x + width / 2] as const;
const topOf = ({ sheets }: Stack) => sheets[0].picture.id;

describe("the row", () => {
  test("lanes are left for the entries, and pictures grow only where that costs none", () => {
    const rows = [ROOMS[844], ROOMS[667], ROOMS[664]].map((room) => prepareAt(room, life, photos).rows);
    expect(rows.map(({ own }) => own.length)).toEqual([4, 2, 2]);
    expect(rows.map(({ pictures }) => pictures!.size)).toEqual([MOST_PICTURE_PX, PICTURE_PX + 1, PICTURE_PX]);
  });
  test("is there only with photos of entries that are there", () => {
    const { rows, pictures } = prepareAt(ROOM, life, [photo(event("Not theirs", on(2020)))]);
    expect([rows, pictures]).toEqual([prepareAt(ROOM, life, []).rows, null]);
    expect(layout(prepareAt(ROOM, life, []), viewAt(DAY), NOW).stacks).toEqual([]);
  });
  test("is left out on a phone held sideways", () => {
    const sideways = { ...ROOM, height: 390, top: 70, bottom: 60 };
    expect(prepareAt(sideways, life, photos).rows).toEqual(prepareAt(sideways, life, []).rows);
  });
  test("keeps clear of the numbers above it and the first names below it", () => {
    for (const room of Object.values(ROOMS)) {
      const { rows: { groups, own, pictures } } = prepareAt(room, life, photos);
      expect(pictures!.y - pictures!.size / 2).toBeGreaterThanOrEqual(groups + RING_PX / 2 + 2);
      // Letters stand about 10 px above their baseline.
      expect(pictures!.y + pictures!.size / 2).toBeLessThanOrEqual(own[0] - NAME_RISE_PX - 10);
      expect(own[0] - LANE_PX).toBeGreaterThan(pictures!.y);
    }
  });
});

describe.each(LIVES)("at every zoom and place, %s", (_, items, some) => {
  const all = [ROOMS[844], ROOMS[667], ROOMS[664]].map((room) => prepareAt(room, items, some));
  const dated = some.filter((one) => one.taken !== undefined).length;

  test("two pictures only overlap while one slides under the other, and none passes the dot", () => {
    for (const prepared of all) {
      for (const zoom of zooms(1.07)) {
        for (const back of [0, 60, 170, (2 * YEAR) / zoom, (11 * YEAR) / zoom]) {
          const view = viewAt(zoom, back);
          const { stacks } = layout(prepared, view, NOW);
          for (const { x, y, sheets, count, passing, counted } of stacks) {
            expect(y).toBe(prepared.rows.pictures!.y);
            if (x + sheets[0].width / 2 > WIDTH / 2 + back) throw new Error(`past the dot at zoom ${zoom}`);
            if (sheets.filter(({ opacity }) => opacity > 0.25).length > SHEETS + 1 || sheets.some(({ depth, opacity }) => depth >= SHEETS || !(opacity > 0 && opacity <= 1))) throw new Error("bad sheets");
            if (count < 2 && counted > 0.001 && !passing) throw new Error(`a number on ${count} at zoom ${zoom}`);
          }
          const still = stacks.filter(({ sheets }) => sheets[0].depth === 0 && sheets[0].opacity > 0.5).sort((a, b) => a.x - b.x);
          for (let i = 1; i < still.length; i++) {
            const over = edges(still[i - 1])[1] - edges(still[i])[0];
            if (over > 0) throw new Error(`${over} px over each other at zoom ${zoom}, back ${back}`);
          }
        }
      }
    }
  });

  test("every photo is in one stack, or its time is too loose to stand anywhere", () => {
    const [prepared] = all;
    for (const zoom of zooms(1.15, 1)) {
      // Wide enough for all of a life.
      const view = viewAt(zoom, 0, NOW, (90 * YEAR) / zoom);
      if (view.width > 1e8) continue;
      const { stacks } = layout(prepared, view, NOW);
      const held = stacks.flatMap((stack) => {
        const inside = picturesIn(prepared.pictures!, stack, view);
        expect(inside.length).toBe(stack.count);
        return inside.map(({ id }) => id);
      });
      if (new Set(held).size !== held.length) throw new Error(`counted twice at zoom ${zoom}`);
      const should = prepared.pictures!.placed.filter(({ closest }) => zoom >= closest * Math.sqrt(FADE_ZOOM));
      expect(held.length).toBe(should.length);
    }
    expect(dated).toBeGreaterThan(5);
  });

  test("zooming out, the picture on top of a stack stays there, and none comes to the top", () => {
    const [prepared] = all;
    const exact = { ...prepared, pictures: prepareAt(ROOM, items, some.filter(({ taken }) => taken)).pictures };
    for (const back of [100, (3 * YEAR) / DAY]) {
      let tops: Set<string> | null = null;
      for (const zoom of zooms(1.01, 60, 40 * YEAR)) {
        const view = viewAt(zoom, (back * DAY) / zoom, NOW, 4000);
        const now = new Set(layout(exact, view, NOW).stacks.filter(({ x }) => x > 100 && x < 3900).map(topOf));
        if (tops) for (const id of now) if (!tops.has(id) && ![...tops].includes(id)) {
          // One can come in at the edge of the screen, and nowhere else.
          const stack = layout(exact, view, NOW).stacks.find((s) => topOf(s) === id)!;
          if (stack.x > 160 && stack.x < 3840) throw new Error(`${id} came to the top at zoom ${zoom}`);
        }
        tops = now;
      }
    }
  });

  test("nothing hops or pops", () => {
    const step = 1.005;
    for (const prepared of [all[0], all[2]]) {
      for (const back of [0, 130]) {
        let before = new Map<string, { x: number; depth: number; opacity: number }>();
        for (const zoom of zooms(step, 30, 60 * YEAR)) {
          const after: typeof before = new Map();
          for (const { x, sheets } of layout(prepared, viewAt(zoom, back), NOW).stacks) {
            for (const { picture, depth, opacity } of sheets) after.set(picture.id, { x, depth, opacity });
          }
          for (const [some, others] of [[before, after], [after, before]] as const) {
            for (const [id, { x, depth, opacity }] of some) {
              if (x < 5 || x > WIDTH - 5) continue;
              const other = others.get(id);
              if (!other ? opacity > 0.12 : Math.abs(other.opacity - opacity) > 0.12 || Math.abs(other.depth - depth) > 0.35 || Math.abs(other.x - x) > 6) {
                throw new Error(`${id} from ${JSON.stringify({ x, depth, opacity })} to ${JSON.stringify(other)} at zoom ${zoom}`);
              }
            }
          }
          before = after;
        }
      }
    }
  });

  test("travel changes nothing but where they are", () => {
    for (const zoom of [60, DAY / 100, 3 * DAY, 60 * DAY, 2 * YEAR]) {
      const seen = new Map<string, string>();
      for (let back = 0; back < 2000; back += 37) {
        for (const { x, sheets, count, passing } of layout(all[0], viewAt(zoom, back), NOW).stacks) {
          const is = JSON.stringify([Math.round((x - back) * 100), sheets.map(({ picture, depth }) => [picture.id, depth.toFixed(6)]), count, passing]);
          const was = seen.get(sheets[0].picture.id) ?? is;
          if (was !== is) throw new Error(`${was} became ${is} at zoom ${zoom}`);
          seen.set(sheets[0].picture.id, is);
        }
      }
    }
  });
});

describe("where a photo stands", () => {
  const anchorOf = (item: Item, one: Picture, now = NOW) => prepareAt(ROOM, [item], [one], now).pictures!.placed[0];
  const utc = (...parts: [number, number, number, number?, number?]) => fromUnixMs(Date.UTC(parts[0], parts[1] - 1, ...(parts.slice(2) as [number])));
  const near = (a: Moment, b: Moment) => Math.abs(diffSeconds(a, b));

  test("at the time it was taken, inside its entry's time", () => {
    const at = new Date(Date.UTC(2024, 3, 9, 14, 5));
    for (const item of [span("Trip", on(2024, 4, 3), on(2024, 4, 17)), event("That month", on(2024, 4)), event("That day", on(2024, 4, 9)), event("About then", around(on(2024))),
      span("From then on", on(2020), "unknown"), span("Until then", "unknown", on(2025)), span("Still", on(2020), "ongoing"), span("Always", "unknown", "ongoing")]) {
      expect(near(anchorOf(item, photo(item, at)).anchor, utc(2024, 4, 9, 14, 5))).toBeLessThan(1);
    }
  });
  test("at its entry's place when it says something else, or nothing", () => {
    const trip = span("Trip", on(2024, 4, 3), on(2024, 4, 17));
    for (const taken of [undefined, new Date(Date.UTC(2019, 0, 1)), new Date(Date.UTC(2024, 3, 25))]) {
      expect(near(anchorOf(trip, photo(trip, taken)).anchor, utc(2024, 4, 10, 12))).toBeLessThan(DAY);
    }
  });
  test("not after now, when a camera's clock was wrong", () => {
    const still = span("Still", on(2020), "ongoing");
    expect(diffSeconds(NOW, anchorOf(still, photo(still, new Date(Date.UTC(2099, 0, 1)))).anchor)).toBeGreaterThan(YEAR);
    expect(diffSeconds(NOW, anchorOf(still, photo(still, new Date(Date.UTC(2026, 11, 28, 6)))).anchor)).toBe(0);
  });

  const strengthOf = (item: Item, one: Picture, screens: number, seconds: number) => {
    const prepared = prepareAt(ROOM, [item], [one]);
    const zoom = seconds / (screens * WIDTH);
    const { anchor } = prepared.pictures!.placed[0];
    return layout(prepared, viewAt(zoom, diffSeconds(NOW, anchor) / zoom), NOW).stacks[0]?.sheets[0].opacity ?? 0;
  };
  test("with no date of its own, it leaves before it could be taken for one", () => {
    const loose = event("Learned to swim", around(on(2009)));
    const { length } = prepareAt(ROOM, [loose], []).own[0];
    expect([0.1, 1, 1.3, 2.1, 50, 1e5].map((screens) => strengthOf(loose, photo(loose), screens, length))).toEqual([1, 1, 1, 0, 0, 0]);
    // A day is loose too, up close: a picture has no width to say so with.
    const day = event("Snow", on(2024, 1, 5));
    expect([1, 3, 24].map((screens) => strengthOf(day, photo(day), screens, DAY))).toEqual([1, 0, 0]);
    // The same entry, and a photo that knows when it was taken.
    const known = photo(loose, new Date(Date.UTC(2009, 5, 1, 12)));
    expect(strengthOf(loose, known, 1e5, length)).toBe(1);
  });
  test("on an entry with an end nobody knows, it could be from much longer", () => {
    const from = span("Working at the bakery", on(2007, 3, 1), "unknown");
    expect(strengthOf(from, photo(from), 1, DAY)).toBe(0);
    expect(strengthOf(from, photo(from), 1, 19 * YEAR)).toBe(1);
  });
  test("photos that have faded hold no place and gather nothing", () => {
    const home = span("Home", on(2020), "ongoing");
    const undated = Array.from({ length: 50 }, () => photo(home));
    const { anchor } = prepareAt(ROOM, [home], undated).pictures!.placed[0];
    const ms = Date.UTC(2026, 11, 27, 18, 30, 12) - diffSeconds(NOW, anchor) * 1000;
    const [a, b] = [-60, 60].map((minutes) => photo(home, new Date(ms + minutes * 60_000)));
    // They would stand 72 px apart, with fifty between them.
    const zoom = 100;
    const view = viewAt(zoom, diffSeconds(NOW, anchor) / zoom);
    const { stacks } = layout(prepareAt(ROOM, [home], [...undated, a, b]), view, NOW);
    expect(stacks.map(({ count, x }) => [count, Math.round(x)]).sort((p, q) => p[1] - q[1])).toEqual([[1, 159], [1, 231]]);
  });
});

test("undated photos come in under what already shows, and a finger finds the stack all the while", () => {
  const cases: [Item, Date, number, number, number, joinsUnseen: boolean][] = [
    [event("Snow", on(2024, 1, 5)), new Date(Date.UTC(2024, 0, 5, 12, 30)), 5, 60, 300, true],
    [event("Snow", on(2024, 1, 5)), new Date(Date.UTC(2024, 0, 5, 14)), 5, 60, 300, false],
    [event("That month", on(2024, 4)), new Date(Date.UTC(2024, 3, 17)), 1, 2000, 6000, true],
  ];
  for (const [item, at, undated, from, to, joinsUnseen] of cases) {
    const timed = photo(item, at);
    const prepared = prepareAt(ROOM, [item], [timed, ...Array.from({ length: undated }, () => photo(item))]);
    for (const zoom of zooms(1.005, from, to)) {
      const l = layout(prepared, viewAt(zoom, diffSeconds(NOW, fromUnixMs(at.getTime())) / zoom), NOW);
      const stack = l.stacks.find(({ sheets }) => sheets.some(({ picture }) => picture === timed));
      // Under a stack of others that was there to be seen, it can be too deep to show.
      if (!stack && !joinsUnseen) continue;
      if (joinsUnseen && topOf(stack!) !== timed.id) throw new Error(`covered at zoom ${zoom}`);
      const half = stack!.sheets.find(({ picture }) => picture === timed)!.width / 2;
      for (const x of [stack!.x - half + 1, stack!.x, stack!.x + half - 1]) {
        const [hit, ...others] = hits(l, x, stack!.y);
        if (!hit || !("stack" in hit) || hit.stack.passing || others.length > 0) throw new Error(`missed at zoom ${zoom}, ${x - stack!.x}`);
      }
    }
  }
});

test("a solid picture answers a finger while a faint one lies on it", () => {
  const walk = event("A long walk", on(2024, 6, 1));
  const at = new Date(Date.UTC(2024, 5, 1, 9));
  const l = layout(prepareAt(ROOM, [walk], [photo(walk, at), photo(walk, at, 0.5)]), viewAt(300, diffSeconds(NOW, fromUnixMs(at.getTime())) / 300), NOW);
  const [stack] = l.stacks;
  const [top, under] = stack.sheets;
  const faint = { ...l, stacks: [{ ...stack, sheets: [{ ...top, opacity: 0.1 }, under] }] };
  expect(hits(faint, stack.x, stack.y)).toEqual([{ stack: faint.stacks[0] }]);
});

test("a photo from near the Big Bang does not move the others", () => {
  const walk = event("A long walk", on(2024, 6, 1));
  const early = event("Long before", on(-13_700_000_000, 1, 1, 12, 30));
  const some = [9, 12, 18].map((hour) => photo(walk, new Date(Date.UTC(2024, 5, 1, hour))));
  const zoom = DAY / 300;
  const view = viewAt(zoom, diffSeconds(NOW, fromUnixMs(Date.UTC(2024, 5, 1, 12))) / zoom);
  const places = (photos: Picture[]) => layout(prepareAt(ROOM, [walk, early], photos), view, NOW).stacks.map((stack) => [topOf(stack), Math.round(stack.x * 1000)]).sort();
  expect(prepareAt(ROOM, [early], [photo(early)]).pictures!.placed[0].closest).toBeLessThan(1);
  expect(places([photo(early), ...some])).toEqual(places(some));
});

test("a photo dated to the second stands at that second, however long ago", () => {
  const early = event("Long before", on(-3_000_000_000, 6, 1));
  const given: GivenDate = { v: 1, about: false, from: { year: -3_000_000_000, month: 6, day: 1, hour: 12, minute: 30, second: 20 } };
  const prepared = prepareAt(ROOM, [early], [photo(early, given)]);
  const { anchor } = prepared.pictures!.placed[0];
  for (const zoom of [0.01, 1, 60]) {
    for (const px of [-100, 0.25, 100]) {
      const [stack] = layout(prepared, { center: add(anchor, px * zoom), secPerPx: zoom, width: WIDTH }, NOW).stacks;
      expect(stack.x).toBeCloseTo(WIDTH / 2 - px, 3);
    }
  }
});

test("photos of the same second lie in one stack at every zoom, in their entry's order", () => {
  const party = event("Party", on(2024, 6, 1));
  const at = new Date(Date.UTC(2024, 5, 1, 20));
  const some = Array.from({ length: 30 }, () => photo(party, at));
  const prepared = prepareAt(ROOM, [party], some.toReversed());
  for (const zoom of zooms(3, 0.01)) {
    const view = viewAt(zoom, diffSeconds(NOW, fromUnixMs(at.getTime())) / zoom);
    const [stack, ...others] = layout(prepared, view, NOW).stacks;
    expect(others).toEqual([]);
    expect(stack.sheets.map(({ picture }) => picture.id)).toEqual(some.slice(0, SHEETS).map(({ id }) => id));
    expect(picturesIn(prepared.pictures!, stack, view)).toEqual(some);
  }
});

test("thousands, evenly spaced, are no trouble", () => {
  const long = span("Every day", on(2010), "ongoing");
  const some = Array.from({ length: 5000 }, (_, i) => photo(long, new Date(Date.UTC(2012, 0, 1 + i, 12))));
  const prepared = prepareAt(ROOM, [long], some);
  expect(layout(prepared, viewAt(YEAR, 100), NOW).stacks.reduce((sum, { count }) => sum + count, 0)).toBe(5000);
});

test("packed for another thread and back, it is the same", () => {
  const prepared = prepareAt(ROOM, life, photos);
  const back: Prepared = unpack(structuredClone(pack(prepared, life, photos)), life, zones, photos);
  expect(back.pictures).toEqual(prepared.pictures);
  for (const zoom of zooms(5)) expect(layout(back, viewAt(zoom, 90), NOW)).toEqual(layout(prepared, viewAt(zoom, 90), NOW));
  expect(pack(prepareAt(ROOM, life, []), life).pictures).toBeNull();
});

describe("a finger", () => {
  const walk = event("A long walk", on(2024, 6, 1));
  const some = [9, 10, 18].map((hour) => photo(walk, new Date(Date.UTC(2024, 5, 1, hour))));
  const prepared = prepareAt(ROOM, [walk], some);
  const zoom = DAY / 300;
  const l = layout(prepared, viewAt(zoom, diffSeconds(NOW, fromUnixMs(Date.UTC(2024, 5, 1, 12))) / zoom), NOW);

  test("finds a stack and a single picture, and what is between is nobody's", () => {
    expect(l.stacks.map(({ count }) => count).sort()).toEqual([1, 2]);
    for (const stack of l.stacks) {
      expect(hits(l, stack.x + 10, stack.y - 10)).toEqual([{ stack }]);
      expect(stack.size).toBeGreaterThanOrEqual(PICTURE_PX);
    }
    const [left, right] = l.stacks.map(({ x }) => x).sort((a, b) => a - b);
    expect(hits(l, (left + right) / 2, l.stacks[0].y)).toEqual([]);
  });
});
