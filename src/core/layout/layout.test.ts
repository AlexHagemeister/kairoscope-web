import { describe, expect, test } from "bun:test";
import { add, BIG_BANG, diffSeconds, fromUnixMs, labelBaseline, moment, tickReach, ticks, UTC, type GivenDate, type Moment, type View } from "../time";
import {
  clearOf, hits, isClear, layout, moreItems, riseAt, pack, prepare, trace, unpack, widthsOf,
  type Item, type Layout, type Prepared, type Room,
} from "./index";
import { around, event, historyItems, inventedLife, measure, NOW, on, random, ROOM, ROOMS, span, withInsets, zones } from "./invented-life.fixture";
import {
  ARRIVES_EARLY, EVENT_LEAVES_SCREENS, FADE_ZOOM, LANE_PX, MAX_HISTORY_LANES, MAX_NAME_PX, MAX_OWN_LANES, MIN_SHAPE_PX, NAME_INSET_PX, NAME_RISE_PX, NAME_TALL_PX, nameRise, SPAN_YIELDS_SCREENS, UNKNOWN_FADE_PX, OVER_YIELDS_SCREENS, PHONE_PX, HAND_ZOOM,
} from "./tuning";
import { countsFor, lasting } from "./prepare";
import { passesFrom } from "./size";

const WIDTH = 390;
const YEAR = 31_556_952;
const DAY = 86_400;
const FADE = Math.log(FADE_ZOOM);

const makeIn = (room: Room) => (items: Item[], now = NOW) => prepare(items, { zones, now, room, measure });
const make = makeIn(ROOM);
/** With the dot this many px right of the middle. */
const viewAt = (secPerPx: number, back = 0, now = NOW, width = WIDTH): View =>
  ({ center: add(now, -back * secPerPx), secPerPx, width });
/** Seconds from now, and an end that is still to come counts as now. */
const fromNow = (at: Moment, now = NOW) => Math.min(0, diffSeconds(at, now));
const xOf = (at: Moment, view: View) => view.width / 2 + diffSeconds(at, view.center) / view.secPerPx;

/** Every zoom from a millisecond to the Big Bang, `step` apart. */
function* zooms(step: number, from = 0.001 / 40, to = 2.7e15) {
  for (let zoom = from; zoom <= to; zoom *= step) yield zoom;
}

const life = inventedLife(300);
const everything = make([...life, ...historyItems]);

/** Screens with room for six lanes of a person's own, for four, for three, for one, which is no phone's. What must always hold, holds on each. */
const UPRIGHT = [...[844, 667, 664, 568].map((height) => ROOMS[height as keyof typeof ROOMS]), { ...ROOMS[568], height: 441 }];
/** And phones held sideways, where there is little height. pictures.test.ts has more on those. */
const ALL = [...UPRIGHT, withInsets(ROOMS[402]), ROOMS[375]].map((room) => {
  const makeHere = makeIn(room);
  return { room, height: room.height, width: room.height === 402 ? 874 : room.height === 375 ? 667 : WIDTH, make: makeHere, everything: makeHere([...life, ...historyItems]) };
});
/** What is about the edge of the screen, or looks for things all the way to it, runs on these only: held sideways the lowest rows end sooner, and fade there. */
const SCREENS = ALL.slice(0, UPRIGHT.length);
test("'and 3 more' stands at the right of the last lane of spans, and a finger finds it", () => {
  const many = Array.from({ length: 24 }, (_, i) => span(`Span ${i}`, on(2026 - i), "ongoing"));
  for (const [room, left] of [[ROOM, WIDTH - NAME_INSET_PX - 11 * measure("0")], [ROOMS[390], WIDTH - NAME_INSET_PX - 11 * measure("0")]] as const) {
    const l = layout(makeIn(room)(many), viewAt((12 * YEAR) / WIDTH), NOW);
    expect(l.more!.left).toBe(left);
    expect(hits(l, left + 20, l.more!.y + 4)).toEqual([{ more: true }]);
  }
});
test("the screens differ in how many lanes they have", () => {
  expect(ALL.map(({ everything: { rows } }) => rows.own.length)).toEqual([MAX_OWN_LANES, 2, 2, 1, 1, 1, 1]);
  expect(ALL.map(({ everything: { rows } }) => rows.history.length)).toEqual([MAX_HISTORY_LANES, 3, 3, 1, 1, 1, 1]);
});

test("on a short screen held sideways history keeps its lane, and only the names that would touch what is at the top fade", () => {
  for (const [height, wide] of [[340, 844], [310, 667]] as const) {
    const prepared = makeIn(ROOMS[height])(historyItems);
    expect(prepared.rows.history).toHaveLength(1);
    const caption = { left: wide / 2 - 80, right: wide / 2 + 80, top: 64 - height / 2, bottom: 82 - height / 2 };
    let [named, faded] = [0, 0];
    for (const zoom of zooms(1.1, YEAR / 10)) {
      const { marks } = layout(prepared, viewAt(zoom, 0, NOW, wide), NOW);
      const clear = clearOf(marks, [caption]);
      expect(clear.map((mark) => ({ ...mark, name: null }))).toEqual(marks.map((mark) => ({ ...mark, name: null })));
      clear.forEach(({ name }, i) => {
        if (!name) return;
        const gap = Math.max(caption.left - name.left - name.width, name.left - caption.right);
        // A small one stands under the words and clear of them.
        const { y } = marks[i];
        if (y - nameRise(name.size) - NAME_TALL_PX * name.size >= caption.bottom) return expect(name).toEqual(marks[i].name!);
        if (gap <= 0) expect(name.opacity).toBe(0);
        if (gap > 22) expect(name).toEqual(marks[i].name!);
        if (gap <= 0) faded++;
        else if (name.opacity > 0.5) named++;
      });
    }
    expect(Math.min(named, faded)).toBeGreaterThan(20);
  }
});

/** What must hold in every frame, whatever is in it. */
function check(l: Layout, view: View, now: Moment, prepared: Prepared) {
  // In a single lane one goes exactly as the next one comes.
  const handsOver = new Set(prepared.own.flatMap(({ item, place }) => (place?.gives !== undefined || place?.takes !== undefined ? [item.id] : [])));
  const dot = xOf(now, view);
  const rows = new Map<number, { from: number; to: number; opacity: number; id: string }[]>();
  const put = (id: string, y: number, from: number, to: number, opacity: number) => {
    if (to > 0 && from < view.width) rows.set(y, [...(rows.get(y) ?? []), { id, from: Math.max(from, 0), to: Math.min(to, view.width), opacity }]);
  };
  for (const { item, y } of l.marks) if (y >= 0) throw new Error(`${item.name} is on the wrong side`);
  if (l.hangs.some(({ y }) => y <= 0) || (l.life && l.life.y >= 0) || (l.more && l.more.y >= 0)) throw new Error("something is on the wrong side");
  for (const { left, right, y, stops, name, opacity, center, dot: isDot, item, touch } of l.marks) {
    for (const x of [left, right, center, ...stops.map((s) => s.x)]) {
      if (!Number.isFinite(x) || x < -41 || x > view.width + 41) throw new Error(`x is ${x}`);
    }
    if (!(opacity > 0 && opacity <= 1) || right < left) throw new Error("bad mark");
    stops.forEach((s, i) => {
      if (!(s.alpha >= 0 && s.alpha <= 1) || (i > 0 && s.x < stops[i - 1].x)) throw new Error("bad stops");
    });
    if (stops.length < 2 || stops[0].x !== left || stops[stops.length - 1].x !== right) throw new Error("stops do not match ends");
    // Shapes past the edge are cut, so only the part on the screen is compared.
    const from = Math.min(left, name?.left ?? left);
    const to = Math.max(right, name ? name.left + name.width : right);
    // The middle of a dot is its time, and half of it can be past now.
    if (Math.max(right, to - (name?.pastDot ?? 0)) > dot + (isDot === 1 && item.kind === "own" ? MIN_SHAPE_PX / 2 : 0) + 1e-6 && left < view.width) throw new Error(`past the dot by ${to - dot}`);
    // Beside a button names move, and as they do they fade, and what they would run into with them. Elsewhere nothing meets, however faint.
    if (!touch) put(item.id, y, from, to, handsOver.has(item.id) ? opacity : 1);
    else {
      put(item.id, y, left, right, opacity);
      if (name) put(item.id, y, name.left, name.left + name.width, opacity * name.opacity);
    }
  }
  for (const { item, x, left, width, y, opacity, hair } of l.hangs) {
    if (x > dot + 1e-6 || left + width > dot + 6 + 1e-6) throw new Error("a name past the dot");
    put(item.id, y, left, left + width, opacity);
    for (const over of l.hangs) {
      // One that has moved in at the edge of the screen fades as a hair comes near it.
      const pad = Math.abs(over.left + over.width / 2 - over.x) < 0.01 ? 5 : 0;
      if (hair * opacity > 0 && over.y < y && over.opacity * hair * opacity > 0.26 && x > over.left - pad && x < over.left + over.width + pad) throw new Error(`the hair of ${item.name} runs through ${over.text}`);
    }
  }
  for (const { x, hair } of l.stacks) for (const { left, width, opacity, text } of l.hangs) {
    if (hair > 0 && opacity > 0.5 && x > left && x < left + width) throw new Error(`the hair of a photo runs through ${text}`);
  }
  for (const [y, row] of rows) {
    row.sort((a, b) => a.from - b.from);
    row.forEach((one, i) => {
      for (const other of row.slice(i + 1)) {
        if (other.from >= one.to - 1e-6) break;
        // One fades out where the other fades in.
        if (other.id !== one.id && one.opacity + other.opacity > 1.05) throw new Error(`overlap at y ${y}, zoom ${view.secPerPx}: ${JSON.stringify([one, other])}`);
      }
    });
  }
}

describe.each(ALL)("at every zoom and place, $height px tall", ({ width, make, everything }) => {
  test("no names or shapes overlap, and nothing is right of the dot", () => {
    const next = random(3);
    for (const zoom of zooms(1.13)) {
      for (const back of [0, 150, 900, next() * (40 * YEAR) / zoom, next() * (diffSeconds(NOW, BIG_BANG) / zoom)]) {
        const view = viewAt(zoom, back, NOW, width);
        check(layout(everything, view, NOW), view, NOW, everything);
      }
    }
  });

  test("the same holds long after it was prepared, as now moves on", () => {
    for (const later of [0.4, 60, 3600, 2 * DAY, 40 * DAY, YEAR]) {
      const now = add(NOW, later);
      for (const zoom of zooms(1.4)) {
        for (const back of [0, 150, later / zoom]) {
          const view = viewAt(zoom, back, now, width);
          check(layout(everything, view, now), view, now, everything);
        }
      }
    }
  });

  test("lives of every size and shape hold too", () => {
    for (const [size, seed] of [[33, 1], [60, 2], [120, 3], [1000, 4]]) {
      const prepared = make([...inventedLife(size, seed), ...historyItems]);
      for (const zoom of zooms(1.6)) {
        for (const back of [0, 150, (seed * 5 * YEAR) / zoom]) {
          const view = viewAt(zoom, back, NOW, width);
          check(layout(prepared, view, NOW), view, NOW, prepared);
        }
      }
    }
  });

});

/** Where each own item is: "shown", "group", "more", or "outside", for one that shows from further out. Fails if it is in two places. */
function whereIsEach(prepared: Prepared, own: Item[], zoom: number, back: number, now = NOW) {
  // A group can stand up to 110 px from an entry it counts, so it can be just off the phone's edge.
  const view = viewAt(zoom, back, now, WIDTH + 2 * (110 - 40));
  const l = layout(prepared, view, now);
  const where = new Map<string, string>();
  const put = (id: string, place: string) => {
    if (where.has(id)) throw new Error(`${id} is in ${where.get(id)} and ${place} at zoom ${zoom}`);
    where.set(id, place);
  };
  for (const m of l.marks) if (m.item.kind === "own" && m.opacity >= 0.5) put(m.item.id, "shown");
  for (const { item, also, opacity } of l.hangs) if (opacity >= 0.5) for (const { id } of [item, ...also]) put(id, "hanging");
  const more = moreItems(prepared, view, now);
  expect(more.length).toBe(l.more?.count ?? 0);
  for (const { id } of more) put(id, "more");
  for (const entry of prepared.own) {
    // A moment whose name waits is a point on the line.
    if (entry.item.timing.end === null) {
      if (!where.has(entry.item.id)) where.set(entry.item.id, "point");
      continue;
    }
    const { item, place, profile } = entry;
    const length = countsFor(entry);
    // Far inside it, and closer in than it shows, or further out than one that comes in late. What no lane has room for is counted from further out.
    const most = !profile.span ? EVENT_LEAVES_SCREENS : item.timing.end === "ongoing" ? SPAN_YIELDS_SCREENS : OVER_YIELDS_SCREENS;
    const isLate = place && profile.span && length > most * WIDTH * place.shape.widest;
    const passed = place ? zoom <= Math.max(place.shape.closest * FADE_ZOOM, passesFrom({ closest: place.shape.closest, widest: (place.name ?? place.shape).widest }, length)) : false;
    const inside = isLate ? length > most * WIDTH * zoom && (passed || zoom > place.shape.widest / FADE_ZOOM) : place ? length > WIDTH * zoom && passed
      : length > (profile.span ? SPAN_YIELDS_SCREENS : EVENT_LEAVES_SCREENS) * WIDTH * zoom;
    if (!where.has(item.id) && inside) where.set(item.id, "outside");
    // So far out that no span can be told from the next, they are one stretch.
    if (!where.has(item.id) && zoom >= prepared.gathers) where.set(item.id, "life");
  }
  return where;
}

describe.each(SCREENS)("a person's own never disappears, $height px tall", ({ height, make, everything }) => {
  const from = new Map(everything.own.map((e) => [e.item.id, diffSeconds(e.from, NOW)]));
  const to = new Map(everything.own.map((e) => [e.item.id, fromNow(e.to)]));

  test("every entry on the screen is shown, counted once, or shows from further out", () => {
    let looked = 0;
    for (const zoom of zooms(1.17)) {
      for (const back of [0, 150, (3 * YEAR) / zoom, (17 * YEAR) / zoom]) {
        const where = whereIsEach(everything, life, zoom, back);
        for (const { id } of life) {
          const left = WIDTH / 2 + back + from.get(id)! / zoom;
          const right = WIDTH / 2 + back + to.get(id)! / zoom;
          if (right < 0 || left > WIDTH) continue;
          looked++;
          if (!where.has(id)) throw new Error(`${id} is nowhere at zoom ${zoom}, back ${back}`);
        }
      }
    }
    expect(looked).toBeGreaterThan(10_000);
  });




  test("the lanes of long spans are never all handed over at once", () => {
    // The one lane of the shortest screen is, since it has none to take turns with.
    if (everything.rows.own.length === 1) return;
    for (const back of [60, 150]) {
      for (const zoom of zooms(1.02, DAY / 100, YEAR / 15)) {
        const spans = layout(everything, viewAt(zoom, back), NOW).marks.filter((m) => m.span && m.right > WIDTH / 2);
        const strongest = Math.max(0, ...spans.map((m) => m.opacity));
        if (strongest < (height === ROOM.height ? 0.85 : 0.65)) throw new Error(`the strongest span is at ${strongest}, zoom ${zoom}`);
      }
    }
  });


  test("twenty things on one day are all there", () => {
    const day = Array.from({ length: 20 }, (_, i) => event(`Thing ${i}`, on(2020, 5, 5)));
    const prepared = make(day);
    const back = diffSeconds(NOW, fromUnixMs(Date.UTC(2020, 4, 5, 12)));
    for (const zoom of zooms(1.5, DAY / (5 * WIDTH), 30 * DAY)) expect(whereIsEach(prepared, day, zoom, back / zoom).size).toBe(20);
  });
});

test.each(SCREENS)("any mix of dates holds, $height px tall: loose, backwards, unknown, in the future, all at once", ({ make }) => {
  for (let seed = 1; seed <= 25; seed++) {
    const next = random(seed);
    const pick = (n: number) => Math.floor(n * next());
    const years = [2, 30, 3000][seed % 3];
    const date = () => {
      const parts = [2027 - pick(years), 1 + pick(12), 1 + pick(28), pick(24), pick(60)].slice(0, 1 + pick(5));
      const given = on(...(parts as [number]));
      return next() < 0.3 ? around(given) : given;
    };
    const own = Array.from({ length: 1 + pick(150) }, (_, i) => {
      const name = "word ".repeat(1 + pick(9));
      const end = [date(), "ongoing", "unknown"] as const;
      const item = next() < 0.6 ? event(name, date())
        : next() < 0.2 ? span(name, "unknown", next() < 0.5 ? "ongoing" : date())
        : span(name, date(), end[pick(3)]);
      return { ...item, id: `r${i}` };
    });
    const prepared = make(own);
    for (const later of [0, 3 * DAY]) {
      const now = add(NOW, later);
      for (const zoom of zooms(1.9)) {
        for (const back of [0, 150, (next() * years * YEAR) / zoom]) {
          const view = viewAt(zoom, back, now);
          check(layout(prepared, view, now), view, now, prepared);
          const where = whereIsEach(prepared, own, zoom, back, now);
          for (const e of prepared.own) {
            const left = WIDTH / 2 + back + fromNow(e.from, now) / zoom;
            const right = WIDTH / 2 + back + fromNow(e.to, now) / zoom;
            if (right > 0 && left < WIDTH && !where.has(e.item.id)) {
              throw new Error(`seed ${seed}: ${e.item.id} is nowhere at zoom ${zoom}, back ${back}`);
            }
          }
        }
      }
    }
  }
});

describe.each(SCREENS)("travel changes nothing but where things are, $height px tall", ({ }) => {
});

test.each(SCREENS)("a name leaves by moving off the screen, and never before, $height px tall", ({ everything }) => {
  for (const zoom of [60, 300, DAY / 20, DAY, 20 * DAY, 100 * YEAR, 5e4 * YEAR, 2e7 * YEAR]) {
    const names = (back: number) => new Map(layout(everything, viewAt(zoom, back), NOW).marks
      .filter((m) => m.name && !m.touch && m.name.opacity * m.opacity > 0.3).map((m) => [m.item.id, m.name!]));
    /** In the last lane names make way for the words for how many more there are. */
    const beside = (back: number) => layout(everything, viewAt(zoom, back), NOW).more !== null;
    let before = names(0);
    for (let back = 5; back < 1500; back += 5) {
      const after = names(back);
      for (const [id, { left, width }] of before) {
        if (!after.has(id) && !beside(back) && left < WIDTH - 6 && left + width > 6) throw new Error(`${id} left early at zoom ${zoom}, back ${back}`);
      }
      before = after;
    }
  }
});

describe.each(SCREENS)("zooming never makes anything hop or pop, $height px tall", ({ make, everything }) => {
  const STEP = 1.02;
  /** The most that strength can change in one step where one has come too close, with a little room for rounding. */
  const MOST_NEAR = (Math.log(STEP) / FADE) * 1.1;
  /** And where things come in, most of it early. */
  const MOST_FAR = MOST_NEAR * ARRIVES_EARLY;
  /** The two ends of a window are further apart than both fades take. */
  const mostAt = (window: { closest: number }, zoom: number) => (zoom <= window.closest * FADE_ZOOM * STEP ? MOST_NEAR : MOST_FAR);

  test("an item keeps its lane, and its strength changes little by little", () => {
    const lanes = new Map<string, number>();
    const windows = new Map([...everything.own, ...everything.history].flatMap(({ item: { id }, place }) => (place ? [[id, place.shape] as const, [`${id} name`, place.name ?? place.shape] as const] : [])));
    const handing = new Set(everything.own.flatMap(({ item: { id }, place }) => (place && (place.gives ?? place.takes) !== undefined ? [id] : [])));
    for (const back of [0, 120]) {
      let before = new Map<string, number>();
      for (const zoom of zooms(STEP)) {
        const after = new Map<string, number>();
        for (const m of layout(everything, viewAt(zoom, back), NOW).marks) {
          const { id } = m.item;
          // That it goes as it rises to the words at the top is in points.test.ts.
          if (m.item.kind === "history" && riseAt(everything.held, zoom) > 0) continue;
          if ((lanes.get(id) ?? m.lane) !== m.lane) throw new Error(`${id} changed lanes`);
          lanes.set(id, m.lane);
          // Near the edge a mark can leave by moving off, which is not a pop.
          if (m.left < 12 || m.right > WIDTH - 12 || m.touch) continue;
          after.set(id, m.opacity);
          if (m.name) after.set(`${id} name`, m.opacity * m.name.opacity);
        }
        const marks = new Set(layout(everything, viewAt(zoom, back), NOW).marks.map((m) => m.item.id));
        for (const [id, strength] of before) {
          const now = after.get(id) ?? (marks.has(id.replace(" name", "")) ? null : 0);
          // In a single lane two change places sooner than things come and go elsewhere, and still bit by bit.
          const most = Math.max(mostAt(windows.get(id)!, zoom), handing.has(id.replace(" name", "")) ? (1.01 * Math.log(STEP)) / Math.log(HAND_ZOOM) : 0);
          if (now !== null && !after.has(id) && strength > most) throw new Error(`${id} popped out at ${zoom}`);
          if (after.has(id) && Math.abs(after.get(id)! - strength) > most) throw new Error(`${id} jumped at ${zoom}`);
        }
        before = after;
      }
    }
    // Enough of them showed to mean something, with a lane or two on the smallest screen.
    expect(lanes.size).toBeGreaterThan(30);
  });

  test("one the person gave no name is called what it is in a lane and in the words for more, and gives way to the named", () => {
    const photo = { ...span("a photo", on(2009), on(2020)), id: "unnamed", unnamed: true as const };
    const seen = new Set<string>();
    // As many longer stretches as there are lanes, and none.
    for (const longer of [everything.rows.own.map((_, i) => span(`Since ${2008 - i}`, on(2008 - i), "ongoing")), []]) {
      const prepared = make([...longer, photo]);
      for (const zoom of zooms(1.05, YEAR / 100, YEAR)) {
        const { more, marks } = layout(prepared, viewAt(zoom, 0), NOW);
        if (more) seen.add("more");
        if (marks.some(({ item, name }) => item.id === "unnamed" && name?.text === "a photo")) seen.add("lane");
      }
    }
    expect(seen).toEqual(new Set(["more", "lane"]));
    const same = [on(2009), on(2009), on(2009), on(2009), on(2009), on(2009), on(2009)].map((date, i) => event(`Named ${i}`, date));
    const crowd = make([{ ...event("a photo", on(2009)), id: "a", unnamed: true as const }, ...same]);
    expect(crowd.own.find(({ item }) => item.id === "a")!.place).toBeNull();
  });

  test("the words for how many more fade too", () => {
    const loose = Array.from({ length: 12 }, (_, i) => event(`Loose ${i}`, around(on(2021))));
    // Each from the middle of something, so that nothing leaves by the edge of the screen.
    for (const [items, ...backs] of [[life, 0, 5, 17], [inventedLife(120, 3), 0, 5, 17], [loose, 5.5]] as [Item[], ...number[]][]) {
      const prepared = make(items);
      for (const back of backs.map((years) => years * YEAR)) {
        let before: number | null = null;
        for (const zoom of zooms(1.01, DAY / 10, YEAR / 25)) {
          const opacity = layout(prepared, viewAt(zoom, back / zoom), NOW).more?.opacity ?? 0;
          // Several can come at once.
          if (before !== null && Math.abs(opacity - before) > 0.35) throw new Error(`from ${before} to ${opacity} at zoom ${zoom}, back ${back}`);
          before = opacity;
        }
      }
    }
  });

});

test("opened again a moment later, everything keeps its lane, also where two are equally long or equally close", () => {
  for (const own of [inventedLife(300, 1), inventedLife(1000, 4)]) {
    const lanes = (now: Moment) => make(own, now).own.map(({ item, place }) => [item.id, place?.lane]);
    const first = lanes(NOW);
    for (const later of [0.137, 1.1, 59.9]) expect(lanes(add(NOW, later))).toEqual(first);
  }
});

describe("with six lanes", () => {
  /** Shown, with both its ends on a phone's screen, at some zoom. */


});

describe("overlapping spans", () => {
  const at = (items: Item[], zoom: number, back = 150) => layout(make(items), viewAt(zoom, back), NOW);

  test("take a lane each, the longest nearest the line", () => {
    const { marks } = at([
      span("Short", on(2020), on(2021)), span("Long", on(2010), "ongoing"), span("Middle", on(2016), on(2023)),
    ], YEAR / 15);
    const lane = Object.fromEntries(marks.map((m) => [m.item.name, m.lane]));
    expect(lane).toEqual({ Long: 0, Middle: 1, Short: 2 });
  });



  test("what comes in late is not counted while one is far inside of it, and the count never jumps", () => {
    const many = Array.from({ length: 24 }, (_, i) => span(`Span ${i}`, on(2026 - i), "ongoing"));
    for (const own of [many, inventedLife(300)]) {
      for (const height of [844, 667, 568, 390] as const) {
        const prepared = prepare(own, { zones, now: NOW, room: ROOMS[height], measure });
        const late = prepared.own.filter((e) => e.profile.span && e.item.timing.end === "ongoing" && e.place && lasting(e) > SPAN_YIELDS_SCREENS * FADE_ZOOM * PHONE_PX * e.place.shape.widest);
        if (own === many) expect(late.length).toBeGreaterThan(height === 844 ? 2 : 0);
        let before: number | null = null;
        for (const zoom of zooms(1.01, 60, 40 * YEAR / WIDTH)) {
          const view = viewAt(zoom);
          const { more } = layout(prepared, view, NOW);
          const counted = new Set(moreItems(prepared, view, NOW).map(({ id }) => id));
          for (const e of late) {
            const screens = lasting(e) / (PHONE_PX * zoom);
            if (screens > SPAN_YIELDS_SCREENS * FADE_ZOOM && counted.has(e.item.id)) throw new Error(`${e.item.id} is counted from ${screens} screens inside`);
          }
          const strength = more?.opacity ?? 0;
          if (before !== null && Math.abs(strength - before) > 0.13) throw new Error(`"and more" goes from ${before} to ${strength} at zoom ${zoom}, ${height}`);
          before = strength;
        }
      }
    }
  });

  test("each chapter of a life has its name on the line for a good stretch of zoom, at half its strength or more", () => {
    const few = [event("Graduation", on(2014, 6, 14)), event("Dinner with Jo", on(2026, 12, 25)), event("The coast", on(2026, 9, 23)), span("School", on(1998, 9), on(2010, 6)), span("The flat on Mill Road", on(2023, 3), "ongoing")];
    // One lane, as on a phone 320 wide with photos, has no room for three that go on alongside each other.
    const oneLane = ["Having a dog", "Living by the lake", "The studio"];
    for (const own of [few, inventedLife(100), inventedLife(300), inventedLife(2000)]) {
      const photo = { id: "p", entryId: own.find(({ timing }) => timing.end === null)!.id, place: 1, ratio: 1 };
      for (const height of [844, 667, 664, 568] as const) {
        for (const photos of [[], [photo]]) {
          const prepared = prepare(own, { zones, now: NOW, room: ROOMS[height], measure, photos });
          const missing = prepared.own.filter((entry) => {
            if (!entry.profile.span) return false;
            const named = entry.place?.name;
            if (!named) return true;
            const alone = { ...prepared, own: [entry], counted: [], tree: null, pictures: null };
            const center = entry.item.timing.end === "ongoing" ? NOW : entry.anchor;
            let strong = 0;
            for (let zoom = named.closest; zoom < named.widest; zoom *= 1.05) {
              const [mark] = layout(alone, { center, secPerPx: zoom, width: WIDTH }, NOW).marks;
              strong += Number(mark?.name && mark.opacity * mark.name.opacity >= 0.5 && mark.name.left < WIDTH && mark.name.left + mark.name.width > 0);
            }
            return 1.05 ** strong < 2;
          }).map(({ item }) => item.name).sort();
          expect({ height, missing }).toEqual({ height, missing: prepared.rows.own.length === 1 && own !== few ? oneLane : [] });
        }
      }
    }
  });

  test("what one goes through keeps its first letters on the screen as it swells", () => {
    const prepared = make([span("The flat on Mill Road", on(2023, 3), "ongoing")]);
    const { closest } = prepared.own[0].place!.shape;
    let swollen = 0;
    for (const zoom of zooms(1.05, closest * 1.05, closest * 12)) {
      const { name } = layout(prepared, viewAt(zoom), NOW).marks[0];
      if (!name) continue;
      expect(name.left).toBeGreaterThan(5);
      swollen += Number(name.left + name.width > WIDTH / 2);
    }
    expect(swollen).toBeGreaterThan(10);
  });

  test("up close, more than there are lanes for leave the closest in scale", () => {
    const many = Array.from({ length: 11 }, (_, i) => span(`Span ${i}`, on(2026 - 2 ** (10 - i)), "ongoing"));
    const { marks } = at(many, YEAR / (4 * WIDTH));
    // Up close, the ones that began last are the ones nearest in scale.
    expect(marks.map((m) => m.item.name)).toContain("Span 10");
  });

  test("zoomed out, a shape outlasts its name for as long as its lane is free", () => {
    const [school, flat] = make([span("Span 1", on(1997), on(2003)), span("Span 0 of the two", on(2020), on(2024))]).own.map((e) => e.place!);
    expect(flat!.lane).toBe(school!.lane);
    expect(flat!.shape.widest / flat!.name!.widest).toBeGreaterThan(1.2);
  });

  test("one goes through a long span, and what is in it is there", () => {
    const some = [span("Home", on(1990), "ongoing"), event("Lunch", on(2026, 12, 27, 12))];
    expect([at(some, 60).marks, at(some, 60).hangs.map((m) => m.item.name)]).toEqual([[], ["Lunch"]]);
  });
});
describe("the big stretches of a life win the space", () => {
  test("zoomed out to a whole life, most of its ten longest spans show by name, and the rest is counted", () => {
    // The last one also has something from long before the life began.
    for (const items of [life, inventedLife(60, 2), inventedLife(1000, 4), [...life, event("The founding", around(on(900)))]]) {
      const prepared = make(items);
      const spans = prepared.own.filter((e) => e.profile.span);
      const longest = new Set(spans.toSorted((a, b) => b.length - a.length).slice(0, 10).map((e) => e.item));
      const zoom = -Math.min(...spans.map((e) => fromNow(e.from))) / 330;
      const shown = layout(prepared, viewAt(zoom, 155), NOW).marks.filter((m) => m.opacity >= 0.5 && longest.has(m.item));
      expect(shown.length).toBeGreaterThanOrEqual(5);
      expect(shown.filter((m) => m.name && m.name.opacity >= 0.5).length).toBeGreaterThanOrEqual(5);
    }
  });

  test("a loose event never takes a lane, or a word, once it is far wider than the screen", () => {
    const loose = Array.from({ length: 12 }, (_, i) => event(`Loose ${i}`, around(on(2021))));
    const prepared = make([...loose, span("The house", on(2015), "ongoing")]);
    for (const zoom of zooms(2, 1, DAY)) {
      const { marks, more } = layout(prepared, viewAt(zoom, (5.5 * YEAR) / zoom), NOW);
      expect([marks.map((m) => m.item.name).filter((name) => name !== "The house"), more]).toEqual([[], null]);
    }
  });




});

describe("shapes", () => {
  const one = (item: Item, zoom: number, back = 150) => {
    const [mark] = layout(make([item]), viewAt(zoom, back), NOW).marks;
    return mark;
  };

  test("a span fades across its loose ends and is solid between them", () => {
    const { stops, left, right } = one(span("x", on(2010), on(2020)), YEAR / 15, 150);
    expect(right - left).toBeCloseTo(11 * 15, 0);
    expect([stops[0].alpha, stops[stops.length - 1].alpha]).toEqual([0, 0]);
    const solid = stops.filter((s) => s.alpha === 1);
    expect(solid[solid.length - 1].x - solid[0].x).toBeCloseTo(9 * 15, 0);
  });


  test("a short loose span does not change at once as it grows", () => {
    const ink = (px: number) => {
      const { stops } = one(span("x", on(2010), on(2011)), (2 * YEAR) / px, (15.99 * px) / 2);
      return stops.slice(1).reduce((sum, s, i) => sum + ((s.alpha + stops[i].alpha) / 2) * (s.x - stops[i].x), 0) / px;
    };
    for (let px = 5.5; px < 30; px += 0.1) expect(Math.abs(ink(px + 0.1) - ink(px))).toBeLessThan(0.05);
  });

  test("a loose date stays loose however far you zoom in", () => {
    const item = span("x", around(on(2009)), "ongoing");
    const middleOf2009 = fromUnixMs(Date.UTC(2009, 6, 2));
    // Closer in one has gone through it.
    const prepared = prepare([item], { zones, now: NOW, room: ROOM, measure });
    for (const zoom of [YEAR / 490, YEAR / 520, YEAR / 550]) {
      const [mark] = layout(prepared, viewAt(zoom, diffSeconds(NOW, middleOf2009) / zoom), NOW).marks;
      const here = mark.stops.filter((s) => s.x >= -40 && s.x <= WIDTH + 40).map((s) => s.alpha);
      expect(Math.max(...here)).toBeLessThan(1);
      expect(Math.min(...here)).toBeGreaterThan(0);
    }
  });


  test("a span a pixel wide can still be seen", () => {
    const mark = one(span("x", on(2020, 1), on(2020, 2)), YEAR / 6);
    expect(mark.right - mark.left).toBeGreaterThanOrEqual(MIN_SHAPE_PX);
    expect(Math.max(...mark.stops.map((s) => s.alpha))).toBe(1);
  });

  test("an unknown end fades over the same px at any zoom, and is gone before the dot", () => {
    for (const zoom of [3 * DAY, 30 * DAY]) {
      const { stops, right } = one(span("x", on(2020, 1, 1), "unknown"), zoom, (6.98 * YEAR) / zoom);
      const solid = stops.findLast((s) => s.alpha === 1)!;
      expect(right - solid.x).toBeCloseTo(UNKNOWN_FADE_PX, 0);
      expect(stops[stops.length - 1].alpha).toBe(0);
    }
    const recent = one(span("x", on(2026, 12, 20), "unknown"), DAY / 4, 0);
    expect(recent.right).toBeLessThanOrEqual(WIDTH / 2);
    expect(recent.stops[recent.stops.length - 1].alpha).toBe(0);
    const justBegun = one(span("x", on(2026, 12, 27, 18, 0), "unknown"), 600, 0);
    expect(justBegun.stops[justBegun.stops.length - 1].alpha).toBe(0);
  });

  test("a span still going, begun nobody knows when, fades out behind the dot", () => {
    for (const zoom of zooms(2, YEAR / 350, YEAR / 5)) {
      const mark = one(span("x", "unknown", "ongoing"), zoom, 0);
      expect(mark.right).toBeCloseTo(WIDTH / 2, 6);
      expect(mark.right - mark.left).toBeCloseTo(UNKNOWN_FADE_PX, 6);
      expect([mark.stops[0].alpha, mark.stops[mark.stops.length - 1].alpha]).toEqual([0, 1]);
    }
  });

  test("a stored entry that ends before it starts still shows", () => {
    expect(one(span("x", on(2020), on(2015)), YEAR / 15)).toBeDefined();
  });

});

describe("the ends of the scale", () => {

  test("the Big Bang is on the screen at full zoom-out, name and all", () => {
    const view = viewAt(diffSeconds(NOW, BIG_BANG) / 167);
    const bang = layout(everything, view, NOW).marks.find((m) => m.item.id === "big-bang")!;
    expect(bang.center).toBeCloseTo(28, 0);
    expect(bang.name!.left).toBeGreaterThan(0);
    expect(bang.opacity).toBe(1);
  });

  test("a millisecond view beside the Big Bang is still in order", () => {
    const view: View = { center: moment(BIG_BANG.day, 1), secPerPx: 0.001 / 40, width: WIDTH };
    check(layout(everything, view, NOW), view, NOW, everything);
  });
});

describe("history", () => {
  const onlyHistory = make(historyItems);

  test("shows a few things at every zoom from a lifetime out, and never a crowd", () => {
    for (const zoom of zooms(1.05, (60 * YEAR) / WIDTH, diffSeconds(NOW, BIG_BANG) / 167)) {
      const shown = layout(onlyHistory, viewAt(zoom, 120), NOW).marks.filter((m) => m.opacity >= 0.5 && m.right > 0);
      expect(shown.length).toBeGreaterThanOrEqual(2);
      expect(shown.length).toBeLessThanOrEqual(12);
      expect(shown.every((m) => m.name !== null)).toBe(true);
    }
  });

  test("leaves the present alone up close", () => {
    for (const zoom of zooms(1.5, 1e-4, 600)) expect(layout(onlyHistory, viewAt(zoom), NOW).marks).toEqual([]);
  });

  test("a turning point outlasts lesser things around it", () => {
    const at = (importance: number, name: string, year: number): Item => ({
      id: name, kind: "history", name, importance, timing: { start: on(year), end: null },
    });
    const crowd = [...Array(8)].map((_, i) => at(4, `detail ${i}`, 1500 + i));
    const { marks } = layout(make([...crowd, at(1, "turning point", 1504)]), viewAt(YEAR, 400), NOW);
    expect(marks.find((m) => m.item.id === "turning point")?.opacity).toBe(1);
    expect(marks.length).toBeLessThanOrEqual(4);
  });

});

describe("a screen of any size", () => {
  test.each([[568, 100, 80], [667, 110, 90], [932, 150, 100], [390, 70, 50]])("%i px tall", (height, top, bottom) => {
    const prepared = prepare([...life, ...historyItems], { zones, now: NOW, room: { ...ROOM, height, top, bottom }, measure });
    for (const zoom of zooms(3)) {
      const view = viewAt(zoom, 300, NOW, 844);
      check(layout(prepared, view, NOW), view, NOW, prepared);
    }
  });
});

test("the order entries arrive in makes no difference", () => {
  const next = random(9);
  const shuffled = [...life].sort(() => next() - 0.5);
  for (const zoom of zooms(4)) {
    const sorted = (l: Layout) => l.marks.map((m) => `${m.item.id} ${m.lane} ${m.opacity}`).sort();
    expect(sorted(layout(make(shuffled), viewAt(zoom, 150), NOW))).toEqual(sorted(layout(make(life), viewAt(zoom, 150), NOW)));
  }
});


test("a long name is cut to fit, and never inside a letter", () => {
  const { own } = make([event("👩‍👩‍👧‍👦".repeat(80), on(2020)), event("Short", on(2021))]);
  expect(own[0].text).toMatch(/^(👩‍👩‍👧‍👦)+…$/u);
  expect(own[0].nameWidth).toBeLessThanOrEqual(MAX_NAME_PX);
  expect(own[1].text).toBe("Short");
});

describe("a finger", () => {



});

describe("opening a group", () => {


});

test("packed and unpacked, it lays out the same", () => {
  const own = [...life, event("A name far too long to be drawn whole on a phone", on(2020, 2))];
  const widths = widthsOf(own.map((item) => item.name), measure);
  // As it goes to another thread: only what was measured beforehand, and only what can be copied.
  const there = prepare(own, { zones, now: NOW, room: ROOM, measure: (text) => widths.get(text)! });
  const back = unpack(structuredClone(pack(there, own)), own, zones);
  for (const zoom of zooms(2)) {
    const view = viewAt(zoom, 150);
    expect(layout(back, view, NOW)).toEqual(layout(there, view, NOW));
  }
  expect(unpack(pack(make([]), []), [], zones).own).toEqual([]);
});

test("an entry can be traced on the line when no lane shows it", () => {
  const [entry] = make([event("Then", on(2009))]).own;
  const back = (17 * YEAR) / DAY;
  expect(trace(entry, viewAt(DAY, back), NOW)).toMatchObject({ y: 0, name: null, opacity: 1 });
  expect(trace(entry, viewAt(DAY), NOW)).toBeNull();
});

// Promises that were there before spans went over the line, and that hold as they did.

test("nothing overlaps the ruler's labels at any zoom, and the names over them stand further from dates than from each other", () => {
  for (const { height, everything } of ALL) {
    for (const zoom of zooms(1.3)) {
      for (const back of [0, 900, diffSeconds(NOW, BIG_BANG) / zoom - 100]) {
        const view = viewAt(zoom, back);
        const { topRank } = ticks(view, UTC, "en-US");
        const row = labelBaseline(topRank, height);
        const mine = layout(everything, view, NOW);
        const { marks } = { marks: [...mine.marks.filter(({ item }) => item.kind === "own"), ...layout(everything, view, NOW, mine.rise).marks.filter(({ item }) => item.kind === "history")] };
        if (row + 4 > -tickReach(topRank, height) - 8) throw new Error(`a tick reaches the labels at ${zoom}`);
        const lowest = Math.max(...marks.map(({ y }) => y));
        if (lowest + 3 > row - 11 - 8) throw new Error(`a shape reaches the labels at ${zoom}`);
        if (row - (lowest - NAME_RISE_PX) <= LANE_PX) throw new Error(`a name and a date are one list at ${zoom}`);
        if (mine.life && mine.life.y + 1 > row - 11) throw new Error(`a life lies in the labels at ${zoom}`);
      }
    }
  }
});

test("the dot off the left edge leaves an empty screen", () => {
  for (const zoom of zooms(3)) {
    const { marks, hangs, specks, life } = layout(everything, viewAt(zoom, -500), NOW);
    expect([marks.filter((m) => m.right > 0).length, hangs.length, specks.filter(({ x, width }) => x + width / 2 > 0).length, life]).toEqual([0, 0, 0, null]);
  }
});

test("a span no longer than the screen is always shown or counted", () => {
  const next = random(3);
  const lives = [life, inventedLife(24), ...Array.from({ length: 40 }, () => Array.from({ length: 18 }, (_, i) => {
    const year = 1990 + Math.floor(34 * next());
    return span(`${i}`, on(year), next() < 0.3 ? "ongoing" : on(year + Math.floor((2026 - year) * next())));
  }))];
  for (const { make } of ALL) for (const own of lives) {
    const prepared = make(own);
    for (const e of prepared.own.filter(({ profile }) => profile.span)) {
      const [from, end] = [diffSeconds(e.from, NOW), fromNow(e.to)];
      if (from >= end) continue;
      for (const screens of [0.05, 0.13, 0.18, 0.25, 0.4, 0.6, 0.8, 0.99]) {
        const zoom = (end - from) / (screens * WIDTH);
        if (zoom >= prepared.gathers) continue;
        const view = viewAt(zoom, -(from + end) / 2 / zoom);
        const shown = layout(prepared, view, NOW).marks.some((m) => m.item === e.item && m.opacity >= 0.5);
        if (shown === moreItems(prepared, view, NOW).includes(e.item)) throw new Error(`${e.item.name} at ${screens} screens: ${shown ? "twice" : "nowhere"}`);
      }
    }
  }
});

test.each(ALL)("lanes, strengths, and names are the same from any place, $height px tall", ({ everything }) => {
  for (const zoom of [60, DAY / 100, DAY / 5, 3 * DAY, 11 * DAY, 60 * DAY, 200 * DAY, 2 * YEAR, 900 * YEAR, 2e7 * YEAR]) {
    const seen = new Map<string, string>();
    for (let back = 0; back < 3000; back += 37) {
      for (const { item, lane, y, opacity, name, touch } of layout(everything, viewAt(zoom, back), NOW).marks) {
        // Beside the words for how many more there are names make room.
        for (const [key, value] of [[item.id, [lane, y, opacity].join()], [`${item.id} name`, name && !touch ? `${name.opacity}` : null]] as const) {
          if (value === null) continue;
          if ((seen.get(key) ?? value) !== value) throw new Error(`${key} changed at zoom ${zoom}`);
          seen.set(key, value);
        }
      }
    }
  }
});

test("one after the other share a lane", () => {
  const { marks, more } = layout(make(Array.from({ length: 7 }, (_, i) => span(`${i}`, on(1996 + 4 * i), on(1998 + 4 * i)))), viewAt(YEAR / 14, 180), NOW);
  expect(marks.filter((m) => m.opacity === 1)).toHaveLength(7);
  expect(more).toBeNull();
});

test("three things still going fill the three lanes at every zoom from a year out", () => {
  const prepared = make([2013, 2019, 2026].map((year) => span(`${year}`, on(year), "ongoing")));
  for (const zoom of zooms(1.2, YEAR / WIDTH, (30 * YEAR) / WIDTH)) {
    const { marks, more } = layout(prepared, viewAt(zoom, 150), NOW);
    expect([new Set(marks.map((m) => m.lane)).size, more]).toEqual([MAX_OWN_LANES, null]);
    if (zoom > (7 * YEAR) / WIDTH) expect(marks.every((m) => m.opacity === 1)).toBe(true);
  }
});

test("a span that is over does not take the lane of one still going", () => {
  const own = [span("Home", on(2015), "ongoing"), span("Work", on(2016), "ongoing"), span("Night classes", on(2026, 2), on(2026, 6))];
  const at = (back: number) => layout(make(own), viewAt(YEAR / WIDTH, back), NOW).marks.map((m) => m.item.name).sort();
  expect(at(150)).toEqual(["Home", "Night classes", "Work"]);
  expect(at(5 * WIDTH)).toEqual(["Home", "Work"]);
});

test("a name stands where the loose beginning of its span can be seen", () => {
  const prepared = make([span("x", around(on(2001)), on(2012))]);
  for (const zoom of zooms(1.1, YEAR / 300, YEAR / 12)) {
    for (const { name, stops } of layout(prepared, viewAt(zoom, (24 * YEAR) / zoom), NOW).marks) {
      if (name) expect(stops.find((s) => s.x >= name.left - 1e-6)!.alpha).toBeGreaterThanOrEqual(0.3);
    }
  }
});

test("something from just now shows at home, and one is far inside of today", () => {
  const at = (start: GivenDate, zoom: number) => layout(make([event("Now", start)]), viewAt(zoom, 40), NOW);
  expect(at(on(2026, 12, 27, 18, 30), 1 / 60).hangs[0]?.opacity).toBe(1);
  for (const start of [around(on(2026, 12, 27, 18, 30)), on(2026, 12, 27, 18), on(2026, 12, 27)]) {
    expect(at(start, 1 / 60)).toMatchObject({ marks: [], hangs: [], specks: [], more: null });
    expect(at(start, DAY / WIDTH).hangs[0]?.opacity).toBe(1);
  }
});

test("history never changes how a person's own is laid out", () => {
  const alone = make(life);
  for (const zoom of zooms(2)) {
    const [{ marks: both, ...rest }, { marks: own, ...same }] = [layout(everything, viewAt(zoom, 150), NOW), layout(alone, viewAt(zoom, 150), NOW)];
    expect(both.filter((m) => m.item.kind === "own")).toEqual([...own]);
    expect(rest).toEqual(same);
  }
});

test("no entries at all is an empty line", () => {
  expect(layout(make([]), viewAt(1), NOW)).toEqual({ marks: [], life: null, hangs: [], stacks: [], specks: [], more: null, rise: 0 });
});

describe("a finger over and under the line", () => {
  const l = layout(make([span("The studio", on(2018), on(2022)), event("Lunch", on(2020, 6, 1))]), viewAt(YEAR / 60, 6.5 * 60), NOW);
  const [studio] = l.marks;
  const [lunch] = l.hangs;
  test("finds a line, its name, a name on its hair, and nothing in an empty place", () => {
    expect(hits(l, studio.center, studio.y)).toEqual([{ mark: studio }]);
    expect(hits(l, studio.name!.left + 4, studio.y - 12)).toEqual([{ mark: studio }]);
    expect(hits(l, lunch.x, lunch.y - 3)).toEqual([{ hang: lunch }]);
    for (const y of [0, 300, labelBaseline(1, 844)]) expect(hits(l, 20, y)).toEqual([]);
    expect(isClear(l, 200, 300)).toBe(true);
    // Too faint to be meant by a finger, and still not empty line.
    const faint = (opacity: number) => ({ ...l, marks: l.marks.map((mark) => ({ ...mark, opacity })), hangs: l.hangs.map((hang) => ({ ...hang, opacity })) });
    for (const [x, y] of [[studio.center, studio.y], [lunch.x, lunch.y]]) expect([hits(faint(0.1), x, y).length, isClear(faint(0.1), x, y), isClear(faint(0), x, y)]).toEqual([0, false, true]);
  });
  test("between two names it may mean either, and on one of them it does not", () => {
    const two = { ...l, marks: [], hangs: [{ ...lunch, left: 100, width: 40 }, { ...lunch, item: { ...lunch.item, id: "b" }, left: 156, width: 40 }] };
    const count = (x: number) => hits(two, x, lunch.y - 3).length;
    expect([count(120), count(147), count(170), count(210)]).toEqual([1, 2, 1, 1]);
  });
});
