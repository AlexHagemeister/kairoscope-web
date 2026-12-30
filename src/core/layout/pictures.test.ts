import { describe, expect, test } from "bun:test";
import { add, diffSeconds, fromUnixMs, tickReach, type GivenDate, type Moment, type View } from "../time";
import { hits, layout, membersOf, moreItems, namesClearOf, pack, picturesIn, prepare, unpack, type Item, type Layout, type Picture, type Prepared, type Stack } from "./index";
import { around, event, inventedLife, measure, NOW, on, random, ROOM, ROOMS, span, withInsets, zones } from "./invented-life.fixture";
import { ARRIVES_EARLY, FADE_ZOOM, MOST_PICTURE_PX, NAME_RISE_PX, NAME_TALL_PX, LEAST_PICTURE_PX, NAMED_AGAIN_PX, RING_PX, SHEETS, THINS_LATE, MORE_GAP_PX, TOUCHABLE } from "./tuning";
import { lasting } from "./prepare";
import { passesFrom } from "./size";

const WIDTH = 390;
const YEAR = 31_556_952;
const DAY = 86_400;

/** The room the app measures on each of these phones. */
const PHONES = [ROOMS[844], ROOMS[667], ROOMS[664]];
const SIDEWAYS = [ROOMS[402], ROOMS[390], ROOMS[375], ...[ROOMS[402], ROOMS[390]].map(withInsets)];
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
  test("pictures are large, and leave the entries at least half the room", () => {
    // The last is 844 with a safe area of 34 at its foot, which is what a phone without a home button keeps.
    const rooms = [...PHONES, ROOMS[568], { ...ROOM, bottom: ROOM.bottom + 58 - 42.2 }];
    const rows = rooms.map((room) => prepareAt(room, life, photos).rows);
    expect(rows.map(({ own }) => own.length)).toEqual([4, 2, 2, 1, 3]);
    expect(rows.map(({ history }) => history.length)).toEqual([4, 3, 3, 1, 4]);
    expect(rows.map(({ pictures }) => pictures!.size)).toEqual([80, 63, 62, 55, MOST_PICTURE_PX]);
  });
  test("is there only with photos of entries that are there", () => {
    const { rows, pictures } = prepareAt(ROOM, life, [photo(event("Not theirs", on(2020)))]);
    expect([rows, pictures]).toEqual([prepareAt(ROOM, life, []).rows, null]);
    expect(layout(prepareAt(ROOM, life, []), viewAt(DAY), NOW).stacks).toEqual([]);
  });
  test("held sideways they are as large, and stand lowest, clear of the buttons", () => {
    const rows = SIDEWAYS.map((room) => prepareAt(room, life, photos).rows);
    expect(rows.map(({ pictures }) => pictures!.size)).toEqual([82, 77, 70, 77, 72]);
    expect(rows.map(({ own }) => own.length)).toEqual([1, 1, 1, 1, 1]);
    rows.forEach(({ pictures, own, groups, insets, moreFromRight }, i) => {
      const { height, bottom, corner, cornerRise } = SIDEWAYS[i];
      const { y, size, name, inset } = pictures!;
      expect(own[0] - 24).toBeGreaterThanOrEqual(tickReach(1, height) + 6 - 1e-6);
      expect(groups - RING_PX / 2).toBeGreaterThanOrEqual(own[0] + 4 - 1e-6);
      // The names share the row of the numbers there, over the photos.
      expect(name + 4).toBeLessThanOrEqual(y - size / 2);
      expect(groups + RING_PX / 2 + 4.5).toBeLessThanOrEqual(y - size / 2);
      expect(y + size / 2).toBeLessThanOrEqual(height / 2 - bottom + 1e-6);
      expect(y + size / 2).toBeGreaterThan(height / 2 - cornerRise);
      expect([inset, moreFromRight]).toEqual([{ left: corner, right: corner }, corner]);
      expect([insets.groups, insets.own[0]]).toEqual([{ left: 0, right: 0 }, { left: 0, right: 0 }]);
    });
  });
  test("without buttons in the corners they have the whole width", () => {
    for (const room of [...SIDEWAYS, ...PHONES]) expect(prepareAt({ ...room, corner: 0, cornerRise: 0 }, life, photos).rows.pictures!.inset).toEqual({ left: 0, right: 0 });
  });
  test("someone with few entries has as few lanes over their photos as those need, and the pictures get the room", () => {
    const notes = [span("By the lake", on(2017, 8), "ongoing"), event("Dinner", on(2026, 12, 18, 19, 30)), event("Snow", on(2026, 12, 27)), event("Quit smoking", on(2024, 11)), event("Museum", on(2026, 10, 3))];
    const seen = [event("The lighthouse", on(2026, 7, 4)), event("Bonfire", on(2025, 8, 9))];
    const theirs = [photo(seen[0], new Date(Date.UTC(2026, 6, 4, 18))), photo(seen[1], new Date(Date.UTC(2025, 7, 9, 21)))];
    const sparse = prepareAt(ROOM, [...notes, ...seen], theirs);
    expect(sparse.rows.own.length).toBe(2);
    for (const { place, pictured } of sparse.own) if (pictured === null) expect(place!.name).not.toBeNull();
    // With nothing but photos there is no lane at all, and they are right under the ticks.
    for (const room of PHONES) {
      const only = prepareAt(room, seen, theirs);
      const { y, size } = only.rows.pictures!;
      expect(size).toBe(MOST_PICTURE_PX);
      expect(y - size / 2).toBeLessThan(tickReach(1, room.height) + 26);
      for (const zoom of zooms(1.1)) {
        for (const at of [NOW, ...only.pictures!.placed.map(({ anchor }) => anchor)]) {
          const l = layout(only, { center: at, secPerPx: zoom, width: WIDTH }, NOW);
          if (l.stacks.some(({ sheets: [{ opacity }] }) => opacity > 0.01) && l.marks.some(({ opacity }) => opacity > 0.99)) throw new Error(`a lane lies over a photo at ${zoom}`);
        }
      }
    }
  });
  test("held sideways, nothing a finger finds is under a button in a corner, and all that is there can be found", () => {
    // The last two are a browser with its bars showing.
    const widths = [874, 844, 667, 874, 844, 844, 667];
    for (const [i, room] of [...SIDEWAYS, withInsets(ROOMS[340]), ROOMS[310]].entries()) {
      const wide = widths[i];
      for (const some of [photos, []]) {
        const prepared = prepareAt(room, life, some);
        for (const zoom of zooms(1.2, 1)) {
          for (const back of [0, 300, (4 * YEAR) / zoom, (20 * YEAR) / zoom]) {
            const l = layout(prepared, viewAt(zoom, back, NOW, wide), NOW);
            const [low, high] = [room.corner - 14, wide - room.corner + 14];
            const cornerTop = room.height / 2 - room.cornerRise;
            const clear = (what: string, left: number, right: number, foot: number) => {
              if (foot > cornerTop && (left < low || right > high)) throw new Error(`${what} is under a button at zoom ${zoom}, back ${back}, ${room.height}`);
            };
            for (const { x, y, size, sheets: [{ width }], clear: seen } of l.stacks) if (seen >= 0.5) clear("a picture", x - width / 2, x + width / 2, y + size / 2);
            for (const { x, y, width, opacity } of l.groups) if (opacity >= 0.5) clear("a number", x - width / 2, x + width / 2, y + RING_PX / 2);
            for (const { name } of l.stacks) if (name && name.opacity >= 0.5) clear(name.text, name.left, name.left + name.width, name.y);
            for (const { y, name, opacity, item, dot, center, touch } of l.marks) {
              if (item.kind !== "own" || opacity < 0.5) continue;
              if (dot === 1) clear(item.name, center - 3, center + 3, y);
              else if (touch) clear(item.name, touch[0], touch[1], y);
              if (name && name.opacity >= 0.5) clear(`the name ${item.name}`, name.left, name.left + name.width, y);
              // And "and 3 more" has its place to itself.
              if (l.more && l.more.opacity > 0.9 && y === prepared.rows.own.at(-1) && name && name.opacity > 0.5 && name.left + name.width > l.more.left) throw new Error(`${item.name} meets more at zoom ${zoom}`);
            }
            const there = new Set([...l.marks.map(({ item }) => item.id), ...l.groups.flatMap((group) => membersOf(prepared, group, viewAt(zoom, back, NOW, wide), NOW).map(({ id }) => id)), ...moreItems(prepared, viewAt(zoom, back, NOW, wide), NOW).map(({ id }) => id),
              ...l.stacks.flatMap((stack) => picturesIn(prepared.pictures!, stack, viewAt(zoom, back, NOW, wide)).map(({ entryId }) => entryId))]);
            for (const entry of prepared.own) {
              const { item, anchor } = entry;
              const length = lasting(entry);
              const x = wide / 2 + back + diffSeconds(anchor, NOW) / zoom;
              // A number can stand 110 px from what it counts, and is gone within a fade of the row's end.
              if (x < room.corner + 135 || x > wide - room.corner - 135 || length > wide * zoom || there.has(item.id)) continue;
              throw new Error(`${item.name} is nowhere at zoom ${zoom}, back ${back}, ${room.height}`);
            }
          }
        }
      }
    }
  });
  test("a name under a picture is the same size wherever one looks from, also beside the buttons in the corners", () => {
    let compared = 0;
    for (const [room, wide] of [[ROOMS[375], 667], [ROOMS[390], 844], [withInsets(ROOMS[390]), 844], [ROOM, WIDTH]] as const) {
      const some = inventedLife(150);
      const prepared = prepareAt(room, some, some.filter(({ id }) => id.startsWith("m")).slice(0, 60).map((item) => photo(item)));
      for (const zoom of zooms(1.1, DAY / 40, YEAR / 40)) {
        const sizes = new Map<string, number>();
        for (let back = 0; back < 3000; back += 40) {
          for (const { name, sheets, x } of layout(prepared, viewAt(zoom, back, NOW, wide), NOW).stacks) {
            if (!name) continue;
            // One moment can be in two stacks, so by where it stands in time too.
            const key = `${sheets[0].picture.id} ${Math.round(x - back)}`;
            const before = sizes.get(key);
            if (before !== undefined) {
              compared++;
              if (Math.abs(name.size - before) > 1e-6) throw new Error(`${name.text} went from ${before} to ${name.size} at ${zoom}, ${wide} wide`);
            }
            sizes.set(key, name.size);
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(1000);
  });
  test("held sideways, whatever of a stretch of time is in clear view shows, with or without room for its name", () => {
    for (const [room, wide] of [[ROOMS[375], 667], [ROOMS[402], 874], [withInsets(ROOMS[390]), 844]] as const) {
      // The lane is as low as the buttons for someone without photos.
      const prepared = prepareAt(room, inventedLife(150), []);
      let nameless = 0;
      for (const zoom of zooms(1.15, DAY / 40, YEAR)) {
        for (let back = 0; back * zoom < 30 * YEAR && back < 9000; back += 25) {
          const { marks, more } = layout(prepared, viewAt(zoom, back, NOW, wide), NOW);
          for (const { item, span, lane, left, right, opacity, name, touch } of marks) {
            if (!span) continue;
            // As strong as in the middle of the screen, where nothing is near.
            const entry = prepared.own.find((one) => one.item === item)!;
            const { shape } = entry.place!;
            const passes = passesFrom({ closest: shape.closest, widest: (entry.place!.name ?? shape).widest }, lasting(entry));
            const goes = passes === 0 ? Math.log(zoom / shape.closest) / Math.log(FADE_ZOOM) : zoom >= passes ? 1 : 1 - (Math.log(passes / zoom) / Math.log(passes / shape.closest)) ** THINS_LATE;
            const whole = Math.min(1, goes, 1 - (1 - Math.min(1, Math.log(shape.widest / zoom) / Math.log(FADE_ZOOM))) ** ARRIVES_EARLY);
            expect(opacity).toBeCloseTo(whole, 6);
            const { left: low, right: high } = prepared.rows.insets.own[lane];
            // Up to the button, or to the words beside it where those can be read.
            const end = more && more.opacity >= TOUCHABLE && lane === prepared.rows.own.length - 1 ? more.left - MORE_GAP_PX : wide - high;
            if (low > 0) {
              expect(touch![0]).toBe(Math.max(left, low));
              expect(touch![1]).toBeCloseTo(Math.min(right, end), 6);
            } else expect(touch ?? [left, right]).toEqual([left, right]);
            if (name && name.opacity < 0.1) nameless++;
          }
        }
      }
      expect(nameless).toBeGreaterThan(0);
    }
  });
  test("down from the line: the numbers, the lanes, the photos, and the names of moments right under them", () => {
    for (const room of [...PHONES, ROOMS[568]]) {
      const { rows: { groups, own, more, pictures, moreFromRight } } = prepareAt(room, life, photos);
      const { y, size, name } = pictures!;
      // The whole life's stretch ends 4.5 px over the ring.
      expect(groups - RING_PX / 2 - 4.5).toBeGreaterThanOrEqual(tickReach(1, room.height) + 5);
      // Letters stand about 10 px above their baseline, and some reach 4 px under it.
      expect(own[0] - NAME_RISE_PX - 10).toBeGreaterThanOrEqual(groups + RING_PX / 2);
      expect(own).toEqual(own.toSorted((a, b) => a - b));
      // The line in the last lane is no title of the picture under it: that is twice as far as the picture's own name, clear of its thickness.
      expect(y - size / 2 - own.at(-1)! - 1).toBeGreaterThanOrEqual(14 - 1e-6);
      expect(y - size / 2 - own.at(-1)! - 1).toBeGreaterThan(2 * (name - NAME_TALL_PX - (y + size / 2)));
      expect(name - NAME_TALL_PX).toBeGreaterThanOrEqual(y + size / 2 + 4);
      expect(name + 4).toBeLessThanOrEqual(room.height / 2 - room.bottom);
      expect([more, moreFromRight]).toEqual([own.at(-1)! - NAME_RISE_PX, 16]);
    }
  });
});

test("a person's lanes come one by one as entries are added, and rarely", () => {
  const next = random(3);
  const order = inventedLife(250, 3).sort(() => next() - 0.5);
  const pictured = new Set(order.filter(({ timing }) => timing.end === null && next() < 0.7).map(({ id }) => id));
  let before: number | null = null;
  let moves = 0;
  // To past where fewer lanes are no longer looked for.
  for (let count = 30; count <= 250; count++) {
    const items = order.slice(0, count);
    const { rows } = prepareAt(ROOM, items, items.filter(({ id }) => pictured.has(id)).map((item) => ({ id: `p${item.id}`, entryId: item.id, place: 0, ratio: 1 })));
    const top = rows.pictures!.y - rows.pictures!.size / 2;
    if (before !== null && Math.abs(top - before) > 28 + 1e-6) throw new Error(`from ${before} to ${top} with the ${count}th entry`);
    if (before !== null && top !== before) moves++;
    before = top;
  }
  expect(moves).toBeLessThanOrEqual(6);
});

describe("beside the words for how many more there are", () => {
  const ALL = [[ROOMS[844], 390], [ROOMS[568], 320], [ROOMS[402], 874], [ROOMS[375], 667]] as const;
  test("a finger on the words finds them, with the line of a chapter under them or not", () => {
    for (const [room, wide] of ALL) for (const some of [photos, []]) {
      const prepared = prepareAt(room, life, some);
      const tapped = { faint: 0, whole: 0 };
      for (const zoom of zooms(1.06, DAY / 40, YEAR)) for (let back = 0; back < 4000; back += 130) {
        const l = layout(prepared, viewAt(zoom, back, NOW, wide), NOW);
        if (!l.more || l.more.opacity < 0.31) continue;
        tapped[l.more.opacity < 0.7 ? "faint" : "whole"]++;
        for (const share of [0, 0.1, 0.5, 0.9]) {
          const found = hits(l, l.more.left + l.more.width * share, l.more.y - 5);
          // While they come a name can still be there with them, as strong as they are, and either may be meant.
          const [first] = found;
          if (l.more.opacity < 0.7 && "mark" in first && first.mark.name!.opacity >= TOUCHABLE && first.mark.name!.left + first.mark.name!.width > l.more.left) continue;
          if (!("more" in first)) throw new Error(`${share} of the way in finds ${JSON.stringify(found[0]).slice(0, 80)} at zoom ${zoom}, back ${back}, ${room.height}`);
        }
      }
      expect(Math.min(tapped.faint, tapped.whole)).toBeGreaterThan(20);
    }
  });
  test("a name goes over to its place beside them, and none jumps or switches as they come", () => {
    let came = 0;
    for (const [room, wide] of ALL) for (const seed of [1, 2]) {
      const items = inventedLife(60 * seed, seed);
      const prepared = prepareAt(room, items, album(items, 40, seed));
      for (const zoom of zooms(1.5, DAY / 40, YEAR / 10)) {
        let before = new Map<string, { left: number; strength: number }>();
        let shown = false;
        for (let back = 0; back < 400; back++) {
          const { marks, more } = layout(prepared, viewAt(zoom, back + (3 * YEAR) / zoom, NOW, wide), NOW);
          if (more !== null && !shown) came++;
          shown = more !== null;
          const after: typeof before = new Map();
          for (const { item, name, opacity } of marks) if (name) after.set(item.id, { left: name.left, strength: opacity * name.opacity });
          for (const [id, is] of after) {
            const was = before.get(id);
            if (!was) continue;
            if (Math.abs(was.strength - is.strength) > 0.25 || (Math.max(was.strength, is.strength) > 0.3 && Math.abs(was.left - is.left) > 7)) throw new Error(`${id} from ${JSON.stringify(was)} to ${JSON.stringify(is)} at zoom ${zoom}, back ${back}, ${room.height}`);
          }
          before = after;
        }
      }
    }
    expect(came).toBeGreaterThan(20);
  });
});

test("the names under pictures make way for what the corner says, as far as that shows", () => {
  const lunch = event("Lunch with Ana", on(2026, 12, 20, 12, 0));
  const prepared = prepareAt(ROOMS[568], [lunch], [photo(lunch, new Date(Date.UTC(2026, 11, 20, 12, 0, 5)))]);
  const { stacks } = layout(prepared, { center: add(NOW, -4 * DAY), secPerPx: DAY / 30, width: 320 }, NOW);
  const { name } = stacks[0];
  const opacityBeside = (left: number, above: number, share = 1) => namesClearOf(stacks, { left, right: 300, top: name!.y - 20 - above, bottom: name!.y - above }, share)[0].name!.opacity;
  expect(name!.opacity).toBe(1);
  expect([opacityBeside(name!.left + 10, 0), opacityBeside(name!.left + 10, 0, 0.5)]).toEqual([0, 0.5]);
  // Beside it, and over it.
  expect(opacityBeside(name!.left + name!.width + 17, 0)).toBeCloseTo(11 / 16);
  expect([opacityBeside(name!.left + name!.width + 22, 0), opacityBeside(name!.left, 14)]).toEqual([1, 1]);
});

describe.each(LIVES)("at every zoom and place, %s", (_, items, some) => {
  const all = PHONES.map((room) => prepareAt(room, items, some));
  const dated = some.filter((one) => one.taken !== undefined).length;

  test("two pictures only overlap while one slides under the other, and none stands at a time after now", () => {
    for (const prepared of all) {
      for (const zoom of zooms(1.07)) {
        for (const back of [0, 60, 170, (2 * YEAR) / zoom, (11 * YEAR) / zoom]) {
          const view = viewAt(zoom, back);
          const { stacks } = layout(prepared, view, NOW);
          for (const { x, y, sheets, count, passing, counted } of stacks) {
            expect(y).toBe(prepared.rows.pictures!.y);
            if (x > WIDTH / 2 + back + 1e-6) throw new Error(`past the dot at zoom ${zoom}`);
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
        for (const { x, sheets, count, passing, name } of layout(all[0], viewAt(zoom, back, NOW, 1200), NOW).stacks) {
          // Nearer the edges a name moves in, and can take its neighbor's room.
          if (x < 400 || x > 800) continue;
          const is = JSON.stringify([Math.round((x - back) * 100), name && [Math.round((name.left - back) * 100), name.opacity.toFixed(4)], sheets.map(({ picture, depth }) => [picture.id, depth.toFixed(6)]), count, passing]);
          const was = seen.get(sheets[0].picture.id) ?? is;
          if (was !== is) throw new Error(`${was} became ${is} at zoom ${zoom}`);
          seen.set(sheets[0].picture.id, is);
        }
      }
    }
  });
});

describe.each(LIVES)("a moment with photos is its picture, %s", (_, items, some) => {
  const all = PHONES.map((room) => prepareAt(room, items, some));
  const boxes = ({ stacks }: Layout) => stacks.map(({ name, x, sheets, passing }) => ({ name, picture: { left: x - sheets[0].width / 2, right: x + sheets[0].width / 2 }, isSolid: !passing && sheets[0].opacity > 0.5 }));

  test("its name stands clear of other names, pictures, and numbers", () => {
    let seen = 0;
    for (const prepared of all) {
      for (const zoom of zooms(1.07)) {
        for (const back of [0, 60, 170, (2 * YEAR) / zoom, (11 * YEAR) / zoom]) {
          const l = layout(prepared, viewAt(zoom, back), NOW);
          const row = boxes(l);
          const clear = (a: { left: number; right: number }, b: { left: number; right: number }) => Math.max(a.left - b.right, b.left - a.right);
          row.forEach(({ name }, i) => {
            if (!name) return;
            seen++;
            const mine = { left: name.left, right: name.left + name.width };
            const { left, right } = row[i].picture;
            if (left >= 0 && right <= WIDTH && (mine.left < Math.min(16, left) - 1e-6 || mine.right > Math.max(WIDTH - 16, right) + 1e-6)) throw new Error(`${name.text} is cut at zoom ${zoom}, back ${back}`);
            if (right < 0 || left > WIDTH) throw new Error(`${name.text} is left of its picture at zoom ${zoom}, back ${back}`);
            if (!(name.opacity > 0 && name.opacity <= 1)) throw new Error("bad name");
            row.forEach((other, k) => {
              if (k === i) return;
              if (other.name && clear(mine, { left: other.name.left, right: other.name.left + other.name.width }) < 10 && name.opacity + other.name.opacity > 1.001) throw new Error(`${name.text} meets ${other.name.text} at zoom ${zoom}, back ${back}`);
              if (other.isSolid && clear(mine, other.picture) < 0 && !sameMoment(l, i, k)) throw new Error(`${name.text} is under another picture at zoom ${zoom}, back ${back}`);
            });
            for (const { x, y, height, width, opacity } of l.groups) {
              // Upright they have rows of their own.
              if (y + height / 2 < name.y - 14 || y - height / 2 > name.y + 4) continue;
              if (clear(mine, { left: x - width / 2, right: x + width / 2 }) < 10 && opacity + name.opacity > 1.001) throw new Error(`${name.text} meets a number at zoom ${zoom}, back ${back}`);
            }
          });
        }
      }
    }
    expect(seen).toBeGreaterThan(50);
  });
  const sameMoment = ({ stacks }: Layout, i: number, k: number) => stacks[i].sheets[0].picture.entryId === stacks[k].sheets[0].picture.entryId;

  test("names come and go without a jump", () => {
    for (const prepared of [all[0], all[2]]) {
      for (const back of [0, 130]) {
        let before = new Map<string, number>();
        for (const zoom of zooms(1.005, 30, 60 * YEAR)) {
          const { stacks } = layout(prepared, viewAt(zoom, back), NOW);
          const after = new Map(stacks.flatMap(({ name, x, sheets }) => (x > 5 && x < WIDTH - 5 ? [[sheets[0].picture.id, name?.opacity ?? 0] as const] : [])));
          for (const [id, opacity] of after) {
            const was = before.get(id);
            if (was !== undefined && Math.abs(was - opacity) > 0.2) throw new Error(`${id} from ${was} to ${opacity} at zoom ${zoom}`);
          }
          before = after;
        }
      }
    }
  });

  test("it is there once: as its picture, or closer in than that in a lane or a count", () => {
    const [prepared] = all;
    const pictured = new Set(prepared.own.filter((entry) => entry.pictured !== null).map(({ item }) => item.id));
    expect([...pictured].sort()).toEqual([...new Set(some.map(({ entryId }) => entryId))].filter((id) => items.find((item) => item.id === id)!.timing.end === null).sort());
    for (const zoom of zooms(1.1, 0.01)) {
      const view = viewAt(zoom, 200, NOW, 600);
      const l = layout(prepared, view, NOW);
      const elsewhere = [...l.marks.filter(({ opacity }) => opacity > 0.501).map(({ item }) => item), ...l.groups.flatMap((group) => membersOf(prepared, group, view, NOW)), ...moreItems(prepared, view, NOW)].map(({ id }) => id);
      const asPicture = new Set(l.stacks.flatMap((stack) => picturesIn(prepared.pictures!, stack, view)).map(({ entryId }) => entryId));
      for (const id of elsewhere) if (pictured.has(id) && asPicture.has(id)) throw new Error(`${id} is there twice at zoom ${zoom}`);
    }
  });
});

test("going closer, a name that came stays, and none takes its place", () => {
  // Every moment of a full life with a photo of its hour, so that only the next names and pictures can take one away.
  const own = inventedLife(400, 7).flatMap(({ id, name, timing: { start, end } }) => (end === null && start !== "unknown" && "from" in start && start.from.month && start.from.day
    ? [{ ...event(name, on(start.from.year, start.from.month, start.from.day)), id }] : []));
  const some = own.map((item, i) => {
    const { from } = item.timing.start as GivenDate;
    return photo(item, new Date(Date.UTC(from.year, from.month! - 1, from.day!, 8 + (i % 12))));
  });
  const prepared = prepareAt(ROOM, own, some);
  let came = new Map<string, number>();
  let named = 0;
  for (const zoom of [...zooms(1.02, 60, 5 * YEAR)].reverse()) {
    const { stacks } = layout({ ...prepared, tree: null }, viewAt(zoom, (4 * YEAR) / zoom, NOW, Math.min(1e6, (12 * YEAR) / zoom)), NOW);
    const next = new Map(came);
    for (const { name, sheets: [{ picture: { entryId } }] } of stacks) {
      const was = came.get(entryId) ?? 0;
      const is = name?.opacity ?? 0;
      if (was > 0.9 && is < 0.7) throw new Error(`${entryId} went from ${was} to ${is} at zoom ${zoom}`);
      next.set(entryId, Math.max(was, is));
      named += Number(is > 0.9);
    }
    came = next;
  }
  expect(named).toBeGreaterThan(1000);
});

describe("a moment and its picture", () => {
  const lunch = event("Lunch by the lake", on(2026, 12, 20));
  const at = new Date(Date.UTC(2026, 11, 20, 20));
  const month = (30 * DAY) / WIDTH;
  const look = (items: Item[], some: Picture[], zoom = month, back = 60) => layout(prepareAt(ROOM, items, some), viewAt(zoom, back), NOW);

  test("no dot, no lane, and its name under it, for one photo and for several", () => {
    for (const some of [[photo(lunch, at)], [photo(lunch, at), photo(lunch), photo(lunch, new Date(+at + 60_000))]]) {
      const { marks, groups, more, stacks } = look([lunch], some);
      expect([marks, groups, more]).toEqual([[], [], null]);
      expect(stacks.map(({ count, name }) => [count, name?.text, name?.opacity])).toEqual([[some.length, "Lunch by the lake", 1]]);
      const { x, name } = stacks[0];
      expect(name!.left + name!.width / 2).toBeCloseTo(x, 6);
    }
  });
  test("without photos it is a dot in a lane", () => {
    expect(look([lunch], []).marks.map(({ item }) => item)).toEqual([lunch]);
  });
  test("one without a name is only its picture", () => {
    const { marks, groups, stacks } = look([{ ...lunch, name: "" }], [photo(lunch, at)]);
    expect([marks.length, groups.length, stacks.length, stacks[0].name]).toEqual([0, 0, 1, null]);
  });
  test("a stretch of time keeps its line, and its photos have no name of their own", () => {
    const trip = span("Two weeks in Japan", on(2026, 12, 3), on(2026, 12, 17));
    const { marks, stacks } = look([trip], [photo(trip, new Date(Date.UTC(2026, 11, 10)))]);
    expect(marks.map(({ item }) => item)).toEqual([trip]);
    expect(stacks.map(({ name }) => name)).toEqual([null]);
  });
  test("several of one day, whose photos fade closer in, are each in a lane or counted", () => {
    for (const room of [ROOM, ...PHONES, ROOMS[568]]) {
      for (const many of [2, 3, 5, 8]) {
        const day = Array.from({ length: many }, (_, i) => event(`Thing ${i}`, on(2024, 6, 1)));
        const prepared = prepareAt(room, day, day.map((one) => photo(one)));
        // Until one is far inside that day.
        for (const zoom of zooms(1.05, DAY / (5 * WIDTH), 3 * DAY)) {
          const view = viewAt(zoom, diffSeconds(NOW, fromUnixMs(Date.UTC(2024, 5, 1, 12))) / zoom);
          const l = layout(prepared, view, NOW);
          // Halfway from one to the other, both are half there.
          if (l.stacks.some(({ sheets: [{ opacity }] }) => opacity > 0.05 && opacity < 0.95)) continue;
          const there = [...l.marks.filter(({ opacity }) => opacity > 0.5).map(({ item }) => item.id), ...l.groups.flatMap((group) => membersOf(prepared, group, view, NOW)).map(({ id }) => id),
            ...(l.more && l.more.opacity > 0.9 ? moreItems(prepared, view, NOW) : []).map(({ id }) => id), ...l.stacks.flatMap((stack) => picturesIn(prepared.pictures!, stack, view)).map(({ entryId }) => entryId)];
          if (there.length !== many || new Set(there).size !== many) throw new Error(`${there.length} of ${many}, ${room.height} px tall, at zoom ${zoom}`);
          if (l.more && l.more.count + l.marks.length !== many) throw new Error("wrong count");
        }
      }
    }
  });
  test("a name leaves where the time of its moment is too loose, and the picture stays at its own", () => {
    const surf = event("Learned to surf", on(2009));
    const morning = new Date(Date.UTC(2009, 5, 3, 10));
    const prepared = prepareAt(ROOM, [surf], [photo(surf, morning)]);
    const seenAt = (screens: number) => {
      const zoom = YEAR / (screens * WIDTH);
      const [{ name, sheets }] = layout(prepared, viewAt(zoom, diffSeconds(NOW, fromUnixMs(+morning)) / zoom), NOW).stacks;
      return [sheets[0].opacity, name?.opacity ?? 0];
    };
    expect([0.5, 1, 1.3, 2.1, 40, 9000].map(seenAt)).toEqual([[1, 1], [1, 1], [1, 1], [1, 0], [1, 0], [1, 0]]);
  });
  test("while the photos of two moments fade together, neither is named", () => {
    const [tea, swim] = ["Tea", "Swim"].map((name) => event(name, on(2024, 6, 1)));
    const prepared = prepareAt(ROOM, [tea, swim], [photo(tea), photo(swim)]);
    for (const zoom of zooms(1.02, 50, DAY)) {
      const { stacks } = layout(prepared, viewAt(zoom, diffSeconds(NOW, fromUnixMs(Date.UTC(2024, 5, 1, 12))) / zoom), NOW);
      expect(stacks.every(({ name }) => name === null)).toBe(true);
    }
  });
  // Smaller pictures part sooner, and then the names under them meet.
  test.each([[ROOM, false], [{ ...ROOMS[375], bottom: 44 }, true]] as const)("two names come in as their pictures part, never touch, and grow, and where they would meet one stays", (room, meet) => {
    const walk = event("Another long walk by the lake", on(2026, 12, 14));
    const long = { ...lunch, name: "A very long lunch by the lake" };
    const some = [photo(long, at), photo(walk, new Date(Date.UTC(2026, 11, 14, 20)))];
    const later = add(NOW, 200 * DAY);
    const prepared = prepareAt(room, [long, walk], some, later);
    const ahead = prepared.pictures!.ranks.get(walk.id) === 0 ? walk.id : long.id;
    let between = 0;
    let before = [0, 0];
    let sizeBefore = 0;
    for (let px = 90; px <= 220; px += 2) {
      const { stacks } = layout(prepared, viewAt((6 * DAY) / px, 0, later, 20_000), later);
      const names = stacks.map(({ name, sheets }) => ({ first: sheets[0].picture.entryId === ahead, opacity: name?.opacity ?? 0, size: name?.size ?? 0, left: name?.left ?? 0, right: name ? name.left + name.width : 0 }));
      const [stays, goes] = names.toSorted((a, b) => Number(b.first) - Number(a.first));
      expect(stays.opacity).toBeGreaterThanOrEqual(goes.opacity);
      if (stays.opacity > 0 && goes.opacity > 0) expect(Math.max(stays.left - goes.right, goes.left - stays.right)).toBeGreaterThan(10);
      if (stays.opacity > goes.opacity + 0.1) between++;
      // They grow as they come, and it takes a while.
      [stays, goes].forEach(({ opacity }, i) => expect(opacity - before[i]).toBeLessThan(0.15));
      if (before[1] > 0) expect(goes.size).toBeGreaterThan(sizeBefore);
      sizeBefore = goes.size;
      before = [stays.opacity, goes.opacity];
    }
    if (meet) expect(between).toBeGreaterThan(3);
    expect(before).toEqual([1, 1]);
  });
  test("things of different names in one stack have none", () => {
    const walk = event("A walk", on(2026, 12, 20));
    expect(look([lunch, walk], [photo(lunch, at), photo(walk, at)]).stacks.map(({ count, name }) => [count, name])).toEqual([[2, null]]);
  });
  test("seen twice, it is named once until its pictures are far apart", () => {
    const some = [photo(lunch, at), photo(lunch, new Date(+at + 3 * 3600_000))];
    const prepared = prepareAt(ROOM, [lunch], some);
    const names = (apart: number) => {
      const zoom = (3 * 3600) / apart;
      return layout(prepared, viewAt(zoom, diffSeconds(NOW, fromUnixMs(+at)) / zoom - apart / 2, NOW, 1000), NOW).stacks.map(({ name }) => name?.opacity ?? 0).sort();
    };
    expect(names(NAMED_AGAIN_PX - 5)).toEqual([0, 1]);
    expect(names(NAMED_AGAIN_PX + 70)).toEqual([1, 1]);
  });
  test("where a photo with no date fades, the day itself comes to a lane in its place", () => {
    const prepared = prepareAt(ROOM, [lunch], [photo(lunch)]);
    const { anchor } = prepared.own[0];
    for (const zoom of zooms(1.05, DAY / (2.4 * WIDTH), 3000)) {
      const { marks, stacks, groups, more } = layout(prepared, viewAt(zoom, diffSeconds(NOW, anchor) / zoom), NOW);
      expect((marks[0]?.opacity ?? 0) + (stacks[0]?.sheets[0].opacity ?? 0)).toBeCloseTo(1, 1);
      expect([groups, more]).toEqual([[], null]);
    }
  });
  test("one the person gave no name has none under its picture, and is called what it is in the lane that takes its place", () => {
    const day = { ...event("a photo", on(2026, 6, 14)), unnamed: true as const };
    const some = [photo(day)];
    const fresh = prepareAt(ROOM, [day], some);
    for (const prepared of [fresh, unpack(pack(fresh, [day], some), [day], zones, some)]) {
      const at = (zoom: number) => layout(prepared, { center: prepared.own[0].anchor, secPerPx: zoom, width: WIDTH }, NOW);
      const far = at((30 * DAY) / WIDTH);
      expect([far.stacks.map(({ name }) => name), far.marks, far.groups, far.more]).toEqual([[null], [], [], null]);
      const near = at(3600 / WIDTH);
      expect([near.stacks, near.marks.map(({ name }) => name?.text)]).toEqual([[], ["a photo"]]);
    }
  });

  test("a finger on the name means the picture", () => {
    const l = look([lunch], [photo(lunch, at)]);
    const { name } = l.stacks[0];
    expect(hits(l, name!.left + 2, name!.y + 6)).toEqual([{ stack: l.stacks[0] }]);
  });
});

describe("a picture's middle is its time", () => {
  const SCREENS = [[390, ROOMS[844]], [874, ROOMS[402]], [844, withInsets(ROOMS[390])], [667, ROOMS[375]]] as const;
  // Twelve in two years, the last of them an hour ago.
  const hours = [1, 50, 220, 700, 1500, 2300, 4000, 6100, 9000, 11_000, 14_000, 17_000];
  const items = hours.map((_, i) => ({ ...event(`Thing ${i}`, on(2026)), timing: { start: { ...on(2024), to: { year: 2026 } }, end: null } }));
  const some = items.map((item, i) => photo(item, new Date(Date.UTC(2026, 11, 27, 18, 30, 12) - hours[i] * 3600_000)));
  // Dated to the second, a photo stands in the middle of it.
  const ago = new Map(some.map(({ id }, i) => [id, hours[i] * 3600 - 0.5]));

  test("at every zoom from seconds to all of time, beside the dot too", () => {
    let stacked = 0;
    for (const [width, room] of SCREENS) {
      const prepared = prepareAt(room, items, some);
      for (const back of [0, 0.3, 140]) {
        for (const zoom of zooms(1.03, 1 / 60, 13.787e9 * YEAR / 167)) {
          const view = viewAt(zoom, back, NOW, width);
          const { stacks } = layout(prepared, view, NOW);
          const isSliding = stacks.some(({ passing }) => passing);
          for (const stack of stacks) {
            const inside = picturesIn(prepared.pictures!, stack, view);
            // While two slide together each is on its way to the middle of both, and never outside of what they hold.
            const xs = inside.map(({ id }) => width / 2 + back - ago.get(id)! / zoom);
            // Near the left edge, or a button there, the one it slides with may be out of sight.
            if (stack.passing || inside.length === 0 || stack.x < prepared.rows.pictures!.inset.left + 2 * stack.size) continue;
            const mean = xs.reduce((sum, x) => sum + x, 0) / xs.length;
            if (Math.abs(stack.x - mean) > (isSliding || isNear(stacks, stack) ? 1.5 * stack.size : 0.1)) throw new Error(`${stack.x} and not ${mean}, zoom ${zoom}, ${width} wide`);
            if (stacks.length === 1 && inside.length === some.length) {
              stacked++;
              // The last sliver of a slide can still be under way.
              expect(Math.abs(stack.x - mean)).toBeLessThan(0.1);
            }
          }
        }
      }
    }
    expect(stacked).toBeGreaterThan(1000);
  });
  /** Another is close enough that they have begun to slide. */
  const isNear = (stacks: readonly Stack[], stack: Stack) => stacks.some((other) => other !== stack && Math.abs(other.x - stack.x) < 1.2 * stack.size + 18.01);

  test("when all of a life is within a px of the dot, so are its photos, its number, and its dots", () => {
    const walk = event("A long walk", on(2026, 12, 20));
    for (const [width, room] of SCREENS) {
      const prepared = prepareAt(room, [...items, walk], some);
      const l = layout(prepared, viewAt(5 * YEAR, 0, NOW, width), NOW);
      expect(l.stacks.map(({ x, count }) => [Math.abs(x - width / 2) < 1, count])).toEqual([[true, 12]]);
      for (const { x } of l.groups) expect(Math.abs(x - width / 2)).toBeLessThan(1);
      const [dot] = layout(prepareAt(room, [walk], []), viewAt(DAY * 100, 0, NOW, width), NOW).groups;
      expect(dot.x).toBeCloseTo(width / 2 - diffSeconds(NOW, prepareAt(room, [walk], []).own[0].anchor) / (DAY * 100), 3);
    }
  });
  test("and its name is under the middle of it there", () => {
    const [{ x, name }] = layout(prepareAt(ROOM, [items[0]], [some[0]]), viewAt((9 * YEAR) / 390), NOW).stacks;
    expect(x).toBeCloseTo(WIDTH / 2, 0);
    expect(name!.left + name!.width / 2).toBeCloseTo(x, 6);
  });
});

describe("a number beside photos", () => {
  const photographed = Array.from({ length: 40 }, (_, i) => event(`Seen ${i}`, on(2026, 12, 21 + (i % 6), i % 24, i)));
  const taken = photographed.map((item) => photo(item));
  const at = (item: Item, view: View) => view.width / 2 + diffSeconds(prepareAt(ROOM, [item], []).own[0].anchor, view.center) / view.secPerPx;

  test("stands at the mean of what it stands for, wherever the moments that are pictures are", () => {
    const before = Array.from({ length: 14 }, (_, i) => event(`Said ${i}`, on(2026, 2 + (i % 2), 1 + i)));
    const among = Array.from({ length: 14 }, (_, i) => event(`Among ${i}`, on(2026, 12, 20 + (i % 7), (i * 5) % 24, 30)));
    for (const words of [before, among]) {
      for (const [room, wide] of [[ROOM, WIDTH], [ROOMS[402], 874], [ROOMS[375], 667]] as const) {
        const prepared = prepareAt(room, [...photographed, ...words], taken);
        const packed = unpack(pack(prepared, [...photographed, ...words], taken), [...photographed, ...words], zones, taken);
        let looked = 0;
        for (const zoom of zooms(1.05, 1e3, 1e8)) {
          const view = viewAt(zoom, 0, NOW, wide);
          const { groups } = layout(prepared, view, NOW);
          expect(layout(packed, view, NOW).groups).toEqual(groups);
          for (const group of groups) {
            const members = membersOf(prepared, group, view, NOW);
            for (const { id } of members) if (taken.some(({ entryId }) => entryId === id)) throw new Error(`${id} is its picture, and counted`);
            // All of it in one number, so that none is on its way to another.
            if (group.passing || members.length < words.length) continue;
            looked++;
            expect(group.x).toBeCloseTo(members.reduce((sum, item) => sum + at(item, view), 0) / members.length, 1);
          }
        }
        expect(looked).toBeGreaterThan(20);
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
    // They would stand 144 px apart, with fifty between them.
    const zoom = 50;
    const view = viewAt(zoom, diffSeconds(NOW, anchor) / zoom);
    const { stacks } = layout(prepareAt(ROOM, [home], [...undated, a, b]), view, NOW);
    expect(stacks.map(({ count, x }) => [count, Math.round(x)]).sort((p, q) => p[1] - q[1])).toEqual([[1, 123], [1, 267]]);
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
  const some = [9, 10, 22].map((hour) => photo(walk, new Date(Date.UTC(2024, 5, 1, hour))));
  const prepared = prepareAt(ROOM, [walk], some);
  const zoom = DAY / 300;
  const l = layout(prepared, viewAt(zoom, diffSeconds(NOW, fromUnixMs(Date.UTC(2024, 5, 1, 12))) / zoom), NOW);

  test("finds a stack and a single picture, and what is between is nobody's", () => {
    expect(l.stacks.map(({ count }) => count).sort()).toEqual([1, 2]);
    for (const stack of l.stacks) {
      expect(hits(l, stack.x + 10, stack.y - 10)).toEqual([{ stack }]);
      expect(stack.size).toBeGreaterThanOrEqual(LEAST_PICTURE_PX);
    }
    const [left, right] = l.stacks.map(({ x }) => x).sort((a, b) => a - b);
    expect(hits(l, (left + right) / 2, l.stacks[0].y)).toEqual([]);
  });
});

describe("where photos are on the line itself", () => {
  test("each that shows is a speck at its time, or in a stretch as wide as its time is loose", () => {
    for (const [, items, some] of LIVES) {
      const prepared = prepareAt(ROOM, items, some);
      const { placed } = prepared.pictures!;
      for (const zoom of zooms(1.2, 1)) for (const back of [0, 150, (6 * YEAR) / zoom]) {
        const { specks } = layout(prepared, viewAt(zoom, back), NOW);
        placed.forEach(({ anchor, closest, first: from, last }, i) => {
          const x = WIDTH / 2 + back + diffSeconds(anchor, NOW) / zoom;
          const wide = diffSeconds(last, from) / zoom;
          const middle = WIDTH / 2 + back + diffSeconds(from, NOW) / zoom + wide / 2;
          const mine = specks.filter(({ range: [first, end], width }) => first <= i && i < end && (width === 0 ? wide < 18 : Math.abs(width - wide) < 1e-6));
          if (x < 0 || x > WIDTH || zoom <= closest) return void (x >= 0 && x <= WIDTH && expect(mine).toEqual([]));
          for (const speck of mine) expect(Math.abs(speck.x - (speck.width > 0 ? middle : x))).toBeLessThan(0.26);
          // Weaker than this is nothing, and what is neither yet nor any more is both.
          if (zoom > closest * FADE_ZOOM && mine.reduce((sum, { opacity }) => sum + opacity, 0) < 0.99) throw new Error(`${i} is nowhere at zoom ${zoom}`);
        });
      }
    }
  });
  test("a stretch keeps to the time its photo can be from, and never passes now", () => {
    const year = (y: number) => diffSeconds(fromUnixMs(Date.UTC(y, 0, 1)), NOW);
    const long = 36 * 3600; // Zones differ.
    const cases: [string, Picture, Item, number, number][] = [];
    const add = (name: string, item: Item, from: number, to: number, taken?: GivenDate) => cases.push([name, photo(item, taken), item, from, to]);
    add("began who knows when", span("Always", "unknown", "ongoing"), -Infinity, 0);
    add("ended who knows when", span("Drawing", on(2008), "unknown"), year(2008), 0);
    add("began who knows when and ended", span("The old house", "unknown", on(1999)), -Infinity, year(2000));
    add("still going", span("A dog", on(2017), "ongoing"), year(2017), 0);
    add("over", span("College", on(2010), on(2013)), year(2010), year(2014));
    add("this year", event("A year", on(2026)), year(2026), 0);
    add("only the month is known", span("Home", on(2020), "ongoing"), -31 * DAY, 0, on(2026, 12));
    add("only the year is known", span("Home", on(2020), "ongoing"), year(2026), 0, on(2026));
    for (const [name, picture, item, from, to] of cases) {
      const prepared = prepareAt(ROOM, [item], [picture]);
      const { closest } = prepared.pictures!.placed[0];
      let seen = 0;
      for (const zoom of [1.05, 1.5, 4, 10].map((times) => closest * times)) for (let back = -400; back < 1600; back += 100) {
        for (const { x, width } of layout(prepared, viewAt(zoom, back), NOW).specks) {
          if (width === 0) continue;
          seen++;
          const [left, right] = [x - width / 2, x + width / 2].map((edge) => (edge - WIDTH / 2 - back) * zoom);
          if (right > 1e-3 * zoom || left < from - long || right > to + long) throw new Error(`${name}: ${left / YEAR} to ${right / YEAR} years from now`);
        }
      }
      expect([name, seen > 0]).toEqual([name, true]);
    }
  });
  test("one from billions of years ago leaves the others where they are", () => {
    const [evening, old] = [event("Bonfire", on(2025, 8, 9, 21, 0)), event("A rock", { v: 1, about: false, from: { year: -4_500_000_000 } })];
    const shots = [0, 1, 2, 3, 4, 5].map((s) => photo(evening, new Date(Date.UTC(2025, 7, 9, 21, 0, 10 * s))));
    const at = { center: fromUnixMs(Date.UTC(2025, 7, 9, 21, 0, 25)), secPerPx: 0.5, width: WIDTH };
    const xs = (items: Item[], some: Picture[]) => layout(prepareAt(ROOM, items, some), at, NOW).specks.map(({ x }) => x);
    expect(xs([evening], shots)).toHaveLength(6);
    expect(xs([evening, old], [...shots, photo(old)])).toEqual(xs([evening], shots));
  });
  test("the more there are within 3 px the larger", () => {
    const evening = event("Bonfire", on(2025, 8, 9, 21, 0));
    const shots = [0, 1, 2, 3].map((s) => photo(evening, new Date(Date.UTC(2025, 7, 9, 21, 0, 10 * s))));
    const crowds = (zoom: number) => layout(prepareAt(ROOM, [evening], shots), { center: fromUnixMs(Date.UTC(2025, 7, 9, 21, 0, 15)), secPerPx: zoom, width: WIDTH }, NOW).specks.map(({ crowd }) => crowd);
    expect(crowds(1)).toEqual([1, 1, 1, 1]);
    expect(crowds(1000)).toHaveLength(1);
    expect(crowds(1000)[0]).toBeCloseTo(4);
  });
  /** Its radius as it is drawn: larger for more, and no larger past 32. */
  const sizeOf = ({ crowd }: { crowd: number }) => 1.8 + (0.8 * Math.min(5, Math.log2(Math.max(1, crowd)))) / 5;
  test("travel only moves them, and nothing blinks or hops while one zooms", () => {
    for (const [, items, some] of LIVES) {
      const prepared = prepareAt(ROOM, items, some);
      for (const zoom of [DAY / 100, 3 * DAY, 60 * DAY]) {
        const seen = new Map<string, string>();
        for (let back = 0; back < 1500; back += 7) for (const { x, width, crowd, opacity, range } of layout(prepared, viewAt(zoom, back), NOW).specks) {
          if (x < 10 || x > WIDTH - 10) continue;
          const is = JSON.stringify([(x - back).toFixed(3), width.toFixed(3), crowd.toFixed(4), opacity.toFixed(4)]);
          const key = `${range[0]} ${width > 0}`;
          if ((seen.get(key) ?? is) !== is) throw new Error(`${seen.get(key)} became ${is} at zoom ${zoom}`);
          seen.set(key, is);
        }
      }
      let before = new Map<string, { x: number; crowd: number; opacity: number; isNew: boolean }>();
      for (const zoom of zooms(1.003, DAY, 40 * YEAR)) {
        const after: typeof before = new Map();
        for (const { x, width, crowd, opacity, range } of layout(prepared, viewAt(zoom, 100), NOW).specks) for (let i = range[0]; i < range[1]; i++) {
          // Under 6 px it is a speck and nothing else, and only just so at first.
          const { first, last } = prepared.pictures!.placed[i];
          const wide = diffSeconds(last, first) / zoom;
          if (width > 0 || wide < 6) after.set(`${i} ${width > 0}`, { x, crowd, opacity, isNew: width === 0 && wide > 5.9 });
        }
        for (const [id, is] of after) {
          const was = before.get(id);
          if (before.size === 0 || is.x < 5 || is.x > WIDTH - 5 || (!was && (is.isNew || is.opacity < 0.05))) continue;
          if (!was || Math.abs(was.x - is.x) > 1.6 || Math.abs(was.opacity - is.opacity) > 0.05 || Math.abs(sizeOf(was) - sizeOf(is)) > 0.3) throw new Error(`${id} from ${JSON.stringify(was)} to ${JSON.stringify(is)} at zoom ${zoom}`);
        }
        before = after;
      }
    }
  });
});
