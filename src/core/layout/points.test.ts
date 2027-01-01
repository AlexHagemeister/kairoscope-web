// What Alex said yes to on 2026-12-31: spans over the line, and moments hanging under it from their own points.
import { describe, expect, spyOn, test } from "bun:test";
import { add, diffSeconds, earliest, labelBaseline, tickReach, type View } from "../time";
import { hits, layout, moreItems, pack, prepare, riseAt, unpack, type Item, type Picture, type Prepared, type Room } from "./index";
import { around, event, historyItems, inventedLife, measure, NOW, on, random, ROOMS, span, zones } from "./invented-life.fixture";
import { Lane } from "./lanes";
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

test("a finger on a name that speaks for others means all of them", () => {
  const twins = [event("One", on(2020, 5, 4, 9, 15)), event("Two", on(2020, 5, 4, 9, 15)), event("Three", on(2020, 5, 4, 9, 15))];
  const prepared = make(twins);
  const center = prepared.own[0].anchor;
  // From far out a hair from the one below would run through the one above, so only that is there. Close in there is no hair, and room for both.
  const far = layout(prepared, { center, secPerPx: 1000, width: 390 }, NOW);
  expect(far.hangs.map(({ text }) => text)).toEqual(["One"]);
  const near = layout(prepared, { center, secPerPx: 1, width: 390 }, NOW);
  expect(near.hangs.map(({ text, depth }) => [text, depth]).sort()).toEqual([["One", 0], ["Three and 1 more", 1]]);
  const both = near.hangs.find(({ depth }) => depth === 1)!;
  expect(hits(near, both.x, both.y - 4)).toEqual([{ hang: both }]);
  expect([both.item, ...both.also].map(({ name }) => name)).toEqual(["Three", "Two"]);
  // Its point is a part of the line, where a tap adds.
  expect(hits(near, both.x, 0)).toEqual([]);
});

describe("two things with the same loose date", () => {
  const bread = event("Made bread", on(2019, 6));
  const book = event("Read a book", on(2019, 6));
  const walk = event("A long walk", on(2019, 6));
  const pictured = event("Graduated", on(2013, 6, 14));
  const seen = (items: readonly Item[], room: Room, justAdded?: string) => {
    const prepared = prepare(items, { zones, now: NOW, room, measure, photos: [{ id: "p", entryId: pictured.id, place: 0, ratio: 1 }], justAdded });
    const { anchor } = prepared.own.find(({ item }) => item.id === bread.id)!;
    return layout(prepared, { center: anchor, secPerPx: (30 * 86400) / 100, width: 390 }, NOW).hangs.toSorted((a, b) => a.depth - b.depth).map(({ text, opacity }) => [text, opacity]);
  };
  test("have a name each where there are two depths, and the third is the first to be counted", () => {
    expect(seen([bread, book, pictured], ROOMS[844])).toEqual([["Made bread", 1], ["Read a book", 1]]);
    expect(seen([walk, bread, book, pictured], ROOMS[844])).toEqual([["A long walk", 1], ["Made bread\nand 1 more", 1]]);
  });
  test("where one speaks for both it is the one just added, and otherwise the first by name, in whatever order they come", () => {
    for (const items of [[bread, book, pictured], [book, pictured, bread]]) {
      expect(seen(items, ROOMS[402])).toEqual([["Made bread and 1 more", 1]]);
      expect(seen(items, ROOMS[402], book.id)).toEqual([["Read a book and 1 more", 1]]);
      expect(seen([...items, walk], ROOMS[844], book.id)[0]).toEqual(["Read a book", 1]);
    }
  });
});

test("where names hang close over the pictures, none stands over one that is not its own, as if it were its title", () => {
  for (const [room, width, atLeast] of [[ROOMS[402], 874, 2], [ROOMS[375], 667, 1.5], [ROOMS[568], 320, 1.5]] as const) {
    const prepared = make(life, room, photos);
    const { placed } = prepared.pictures!;
    const { y, size } = prepared.rows.pictures!;
    let [names, over, screens] = [0, 0, 0];
    for (let zoom = (20 * YEAR) / width; zoom > YEAR / 4 / width; zoom /= 1.3) for (let back = width * 0.3; back * zoom < 15 * YEAR && back < 6 * width; back += width / 3) {
      const { hangs, stacks } = layout(prepared, viewAt(zoom, back, width), NOW);
      screens++;
      for (const { item, opacity, left, width: wide, y: baseline } of hangs) {
        if (opacity < 0.5 || left < 0 || left + wide > width) continue;
        names++;
        if (y - size / 2 - baseline > 30) continue;
        over += Number(stacks.some(({ x, passing, ranges, sheets: [top] }) => !passing && top.opacity > 0.5 && Math.abs(left + wide / 2 - x) < top.width / 2
          && !ranges.some(([first, end]) => placed.slice(first, end).some(({ picture }) => picture.entryId === item.id))));
      }
    }
    // One with no room beside them at any zoom is there all the same. Without the rule it is every fourth.
    expect([room.height, over / names < 0.02, names / screens > atLeast]).toEqual([room.height, true, true]);
  }
});

test("with one lane, a chapter that can be read holds it until the next can", () => {
  for (const [room, width] of [[ROOMS[402], 874], [ROOMS[375], 667], [ROOMS[568], 320]] as const) {
    const items = inventedLife(60);
    const prepared = make(items, room);
    let handing = 0;
    for (let zoom = (12 * YEAR) / width; zoom > YEAR / 4 / width; zoom /= 1.01) {
      const names = layout(prepared, viewAt(zoom, 0.3 * width, width), NOW).marks.flatMap(({ right, opacity, name }) => (right > 0 && name ? [{ strength: opacity * name.opacity, size: name.size }] : []));
      const readable = names.filter(({ strength }) => strength > 0.45);
      if (readable.length === 0 || !readable.some(({ size }) => size > 0.6)) throw new Error(`nothing can be read at ${(zoom * width) / YEAR} years across, ${room.height}: ${JSON.stringify(names)}`);
      handing += Number(names.length > 1);
    }
    expect(handing).toBeGreaterThan(0);
    // The screen has it from another thread.
    const there = unpack(pack(prepared, items), items, zones);
    for (let zoom = 1e6; zoom > 1000; zoom /= 1.1) expect(layout(there, viewAt(zoom, 100, width), NOW)).toEqual(layout(prepared, viewAt(zoom, 100, width), NOW));
  }
});

/** Entries of which that share is dated to a year, a month, or about a day. */
const partlyLoose = (count: number, share: number, years = 20) => {
  const next = random(1);
  const pick = (k: number) => Math.floor(next() * k);
  return Array.from({ length: count }, (_, i) => {
    const [y, m, d, h] = [2026 - years + pick(years), 1 + pick(12), 1 + pick(27), pick(23)];
    return event(`Thing ${i}`, next() < share ? [on(y), around(on(y)), on(y, m), around(on(y, m)), around(on(y, m, d))][pick(5)] : [on(y, m, d), on(y, m, d, h), on(y, m, d, h, pick(60))][pick(3)]);
  });
};

test("a name speaks only for what may have been at its own time", () => {
  let shared = 0;
  for (const [count, years] of [[1000, 20], [600, 3]]) {
    const { own } = make(partlyLoose(count, 0.6, years));
    const byItem = new Map(own.map((entry) => [entry.item, entry]));
    for (const one of own) for (const item of one.also) {
      const other = byItem.get(item)!;
      shared++;
      if (diffSeconds(other.from, one.to) > 0 || diffSeconds(one.from, other.to) > 0) throw new Error(`${one.text} speaks for ${item.name}`);
    }
    expect(own.filter(({ item, place }) => !place && !own.some(({ also }) => also.includes(item)))).toEqual([]);
  }
  expect(shared).toBeGreaterThan(100);
});

test("loose dates do not make everything hang again and again: the work grows with the entries", () => {
  const blocks = spyOn(Lane.prototype, "blocks");
  for (const count of [1000, 3000]) for (const share of [0, 0.2, 0.4]) {
    blocks.mockClear();
    make(partlyLoose(count, share));
    // Each asks once for its name at both depths and once for its hair, in two rounds at most, and some ask to share.
    expect([count, share, blocks.mock.calls.length < 9 * count]).toEqual([count, share, true]);
  }
  blocks.mockRestore();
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

test("a date later today, or from a clock that ran fast, stands at the dot with its name, however close one looks", () => {
  for (const item of [event("Tonight", on(2026, 12, 27, 23)), event("In a quarter of an hour", on(2026, 12, 27, 18, 45)), event("Landed in Auckland", on(2026, 12, 28))]) {
    const prepared = make([item]);
    for (const zoom of [500, 100, 40, 20, 5, 1]) {
      const { hangs, specks } = layout(prepared, viewAt(zoom), NOW);
      expect([item.name, zoom, hangs.map(({ x, opacity, left, width }) => [x, opacity, left + width <= 195 + DOT_PX + 1e-6]), specks.map(({ x }) => x)]).toEqual([item.name, zoom, [[195, 1, true]], [195]]);
    }
  }
});

test("something dated to the day is no gold bar from edge to edge: its stretch leaves at two screens wide, and its name stays", () => {
  const prepared = make([event("Snow", on(2026, 12, 20))]);
  for (const [screens, isThere] of [[1, true], [2.1, false], [8, false]] as const) {
    const zoom = 86400 / (390 * screens);
    const { specks, hangs } = layout(prepared, { center: prepared.own[0].anchor, secPerPx: zoom, width: 390 }, NOW);
    expect([screens, specks.length > 0, hangs.length]).toEqual([screens, isThere, 1]);
  }
});

// Alex, 2026-12-31, when names moved in at the edge: "The names are doing something odd when hitting the edge of the screen."
test("at the edge of the screen a name goes off with its point, as strong and as it is written in the middle, and takes nothing from another", () => {
  for (const [room, width] of [[ROOMS[844], 390], [ROOMS[402], 874], [ROOMS[568], 320]] as const) {
    const prepared = make(life, room, photos);
    let cut = 0;
    for (const zoom of [YEAR / 390, YEAR / 40, YEAR / 2000]) {
      const was = new Map<string, string>();
      for (let back = 100; back < 900; back += 2) {
        const { hangs } = layout(prepared, viewAt(zoom, back, width), NOW);
        for (const { item, x, left, width: wide, align, opacity } of hangs) {
          const is = JSON.stringify([left - x, wide, align * 100, opacity * 100].map((px) => Math.round(px + 1e-3)));
          if ((was.get(item.id) ?? is) !== is) throw new Error(`${item.name} became ${is} from ${was.get(item.id)} at ${zoom}, ${back}`);
          was.set(item.id, is);
          cut += Number(left < 0 && left + wide > 0);
        }
        // None is missing that has any of it on the screen.
        const there = new Set(hangs.map(({ item }) => item.id));
        for (const { item, x, left, width: wide } of layout(prepared, viewAt(zoom, back + 2, width), NOW).hangs) if (x - 2 > 0 && left - 2 < width && left + wide > 2 && !there.has(item.id)) throw new Error(`${item.name} is gone at ${zoom}, ${back}`);
      }
    }
    expect(cut).toBeGreaterThan(20);
  }
});

test("a name that is under its picture does not come back on its hair as the picture leaves the screen", () => {
  const [dinner, walk] = [event("Dinner with everyone by the sea", on(2020, 5, 4, 9, 15)), event("The very long walk over the hills", on(2020, 5, 20, 9, 15))];
  const theirs = [dinner, walk].map((item, i): Picture => ({ id: `p${i}`, entryId: item.id, place: i, ratio: 0.75 }));
  for (const [room, width] of [[ROOMS[844], 390], [ROOMS[402], 874], [ROOMS[568], 320]] as const) {
    const prepared = make([dinner, walk], room, theirs);
    let under = 0;
    for (let zoom = 3e5; zoom > 60; zoom /= 1.2) for (const { item, anchor } of prepared.own) {
      const hung = new Set<number>();
      for (let x = -160; x < width + 160; x += 4) {
        const { hangs, stacks } = layout(prepared, { center: add(anchor, (width / 2 - x) * zoom), secPerPx: zoom, width }, NOW);
        under += stacks.filter(({ name }) => name).length;
        const hang = hangs.find((one) => one.item.id === item.id);
        if (x > 0 && x < width) hung.add(Math.round(20 * (hang?.opacity ?? 0)));
        else if (hang && hang.left + hang.width > 0 && hang.left < width) hung.add(Math.round(20 * hang.opacity));
      }
      expect([item.name, zoom, hung.size]).toEqual([item.name, zoom, 1]);
    }
    expect(under).toBeGreaterThan(50);
  }
});

test("as a minute turns, the name of something in it meets none from the minute after", () => {
  const two = [event("The very long walk over the hills", on(2026, 12, 27, 18, 29)), event("Coffee with Ana", on(2026, 12, 27, 18, 30)), event("Told Lee about the job", on(2026, 12, 27, 18, 28))];
  const old = event("Old", on(2001, 2, 3));
  for (const [height, width] of [[844, 390], [664, 390], [568, 320], [402, 874], [375, 667]] as const) {
    const { from } = make(two).own.find(({ item }) => item === two[1])!;
    for (const second of [1, 3, 8, 12, 20, 30, 45, 59]) for (const back of [0, 100, 300]) for (let zoom = 2; zoom > 0.01; zoom /= 1.03) {
      const now = add(from, second);
      const prepared = prepare([...two, old], { zones, now, room: ROOMS[height], measure, photos: [{ id: "o", entryId: old.id, place: 0, ratio: 1 }] });
      const { hangs } = layout(prepared, { center: add(now, -back * zoom), secPerPx: zoom, width }, now);
      const lastDepth = ({ depth, widths }: (typeof hangs)[number]) => depth + (widths.length > 1 ? prepared.rows.takes : 1) - 1;
      for (const a of hangs) for (const b of hangs) if (a !== b && a.depth <= lastDepth(b) && b.depth <= lastDepth(a) && a.left < b.left + b.width && b.left < a.left + a.width && a.opacity + b.opacity > 1.01) throw new Error(`${a.text} on ${b.text} at ${zoom}, ${second} s in, ${height} tall`);
    }
  }
});

test("inside of the very minute it was, a name is in view at every zoom", () => {
  const item = event("Saw a heron", on(2026, 12, 27, 18, 30));
  for (const [room, width] of [[ROOMS[844], 390], [ROOMS[402], 874], [ROOMS[568], 320]] as const) {
    const prepared = make([item], room, []);
    const { from } = prepared.own[0];
    for (const second of [3, 20, 40, 55]) {
      const now = add(from, second);
      let before: number | null = null;
      for (let zoom = 2; zoom > 0.01; zoom /= 1.01) {
        const [hang] = layout(prepared, { center: now, secPerPx: zoom, width }, now).hangs;
        expect([second, zoom, hang !== undefined && hang.left + hang.width > 20 && hang.left < width - 20 && hang.opacity > 0.9]).toEqual([second, zoom, true]);
        if (before !== null) expect(Math.abs(hang.left - before)).toBeLessThan(12);
        before = hang.left;
      }
    }
  }
});

/** Lives in which most is dated to a year, a month, or about a day, and so are its photos. */
const looseLife = (seed: number, count = 60) => {
  const next = random(seed);
  const pick = (k: number) => Math.floor(next() * k);
  const items = Array.from({ length: count }, (_, i) => {
    const [y, m, d] = [1990 + pick(36), 1 + pick(12), 1 + pick(27)];
    return event(`Thing ${i}`, [on(y), around(on(y)), on(y, m), around(on(y, m)), on(y, m, d), around(on(y, m, d)), on(y, m, d, pick(20))][pick(7)]);
  });
  return { items, photos: Array.from({ length: 50 }, (_, i): Picture => ({ id: `q${i}`, entryId: items[pick(items.length)].id, place: i, ratio: 1 })) };
};

test("with loose photos too a name is never there twice, and no hair to a picture blinks on or off", () => {
  let seen = 0;
  for (const seed of [1, 2, 3, 4]) {
    const { items, photos: theirs } = looseLife(seed);
    const prepared = make(items, ROOMS[844], theirs);
    for (const { anchor } of prepared.pictures!.placed.filter((_, i) => i % 5 === 0)) {
      let before: ReturnType<typeof layout>["stacks"] = [];
      for (let zoom = 1e7; zoom > 50; zoom /= 1.01) {
        const { hangs, stacks } = layout(prepared, { center: anchor, secPerPx: zoom, width: 390 }, NOW);
        const named = new Set(stacks.flatMap(({ name, sheets: [top] }) => (name ? [top.picture.entryId] : [])));
        seen += named.size;
        for (const { item, opacity } of hangs) if (named.has(item.id)) throw new Error(`${seed}: ${item.name} is there twice at ${zoom}, at ${opacity}`);
        for (const { sheets: [top], x, hair } of stacks) {
          const was = before.find((one) => one.sheets[0].picture === top.picture && Math.abs(one.x - x) < 3);
          // A name beside it can hide it, and not faster than that name comes.
          if (was && x >= 0 && x <= 390 && Math.abs(was.hair - hair) > 0.5) throw new Error(`${seed}: the hair to ${top.picture.id} goes from ${was.hair} to ${hair} at ${zoom}`);
        }
        before = stacks;
      }
    }
  }
  expect(seen).toBeGreaterThan(1000);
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
