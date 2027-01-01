// Alex, 2026-12-31, of long names under the line: "they might be better wrapped rather than left long and cut off like they are".
import { describe, expect, test } from "bun:test";
import { add, type View } from "../time";
import { footOf, hits, layout, linesOf, pack, prepare, unpack, widthsOf, type Item, type Picture, type Room } from "./index";
import { event, inventedLife, measure, NOW, on, random, ROOMS, zones } from "./invented-life.fixture";
import { fit, wrap, wrapShared } from "./words";
import { LARGEST, MAX_LINE_PX, WRAPS_PX } from "./tuning";

const YEAR = 31_556_952;
const lines = (name: string) => wrap(name, measure).text.split("\n");

describe("a name", () => {
  test("that is short stays on one line, and a longer one breaks between words into two about even ones", () => {
    expect(lines("Coffee with Ana")).toEqual(["Coffee with Ana"]);
    expect(lines("Lost my keys in the river")).toEqual(["Lost my keys", "in the river"]);
    const next = random(3);
    for (let i = 0; i < 400; i++) {
      const words = Array.from({ length: 3 + Math.floor(next() * 6) }, () => "abcdefghij".slice(0, 1 + Math.floor(next() * 9)));
      const name = words.join(" ");
      const { text, widths, nameWidth } = wrap(name, measure);
      if (text.includes("…")) continue;
      // None of the person's words is lost or changed.
      expect(text.replace("\n", " ")).toBe(name);
      expect(widths).toEqual(text.split("\n").map(measure));
      expect(nameWidth).toBeLessThanOrEqual(MAX_LINE_PX);
      if (widths.length === 1) continue;
      // No other break makes it narrower, but for the px that are not looked for.
      const best = Math.min(...words.slice(1).map((_, k) => Math.max(measure(words.slice(0, k + 1).join(" ")), measure(words.slice(k + 1).join(" ")))));
      expect(nameWidth).toBeLessThanOrEqual(best + 1);
    }
  });
  test("is cut only where two lines do not hold it, or one word is too long for a line", () => {
    const [first, second] = lines("We went back to the lake house and sat on the dock for hours talking about the old days");
    expect([first, second.endsWith("…")]).toEqual(["We went back to the", true]);
    expect(measure(second)).toBeLessThanOrEqual(MAX_LINE_PX);
    expect(lines("Donaudampfschifffahrtsgesellschaft").map((line) => line.endsWith("…"))).toEqual([true]);
    // Such a word does not take the rest with it.
    const [link, rest] = lines("https://maps.app.goo.gl/abcdefghijk lunch here");
    expect([link.startsWith("https://maps."), link.endsWith("…"), rest]).toEqual([true, true, "lunch here"]);
    expect(lines("https://maps.app.goo.gl/abcdefghijk lunch here with everyone from the old street").length).toBe(2);
  });
  test("keeps the two lines it was given, and is never broken where it says it must not be", () => {
    expect(lines("Home\nagain")).toEqual(["Home", "again"]);
    expect(lines("One\ntwo\nthree")).toEqual(["One two three"]);
    expect(lines("Dinner with Theo and\u00a0Lee")).toEqual(["Dinner with", "Theo and\u00a0Lee"]);
  });
  test("in a script without spaces breaks between its words, not before a comma, and an emoji stays whole", () => {
    const [first, second] = lines("夜中に友達と海まで、歩いて花火を見た日のこと");
    expect(first + second).toBe("夜中に友達と海まで、歩いて花火を見た日のこと");
    expect(/^[、。」]/.test(second)).toBe(false);
    // A small letter at the end of a line would be in the middle of a word.
    for (const name of ["友達と二人で駅まで走った夏休みの最後の日", "昨日は友達と一緒に海へ行って楽しかったです", "みんなで作ったケーキを食べちゃった日", "コーヒーとケーキを食べに新しいカフェへ行った"]) {
      const [one, two] = lines(name);
      expect([one + two, /[っゃゅょッャュョ]$/.test(one), /^[っゃゅょッャュョー]/.test(two)]).toEqual([name, false, false]);
    }
    const family = "👩‍👩‍👧‍👦";
    expect(fit(family.repeat(9), measure, 200).text.replaceAll(family, "")).toBe("…");
  });
  test("that speaks for others always says for how many, on the second line if it is not short", () => {
    expect(wrapShared("Snow", 2, measure, null).text).toBe("Snow and 2 more");
    expect(wrapShared("Made bread", 12, measure, null)).toEqual({ text: "Made bread\nand 12 more", widths: [63, 11 * 6.3], nameWidth: 11 * 6.3 });
    expect(wrapShared("Watched the eclipse from the roof", 2, measure, null).text).toMatch(/^Watched the .*…\nand 2 more$/);
    expect(wrapShared("Watched the eclipse from the roof", 2, measure, 100).text).toMatch(/… and 2 more$/);
  });
});

const TITLES = ["Drove up the coast with Ana and the dog", "Watched the eclipse from the roof with everyone", "Lost my keys in the river", "Snow", "Told Lee about the job", "夜中に友達と海まで歩いて花火を見た", "We sat on the dock for hours talking about the old days and the boat", "Museum", "Fixed the bike", "Donaudampfschifffahrtsgesellschaft"];
const next = random(11);
const life = Array.from({ length: 160 }, (_, i): Item => {
  const [year, month, day] = [2026 - Math.floor(14 * next() ** 1.8), 1 + Math.floor(12 * next()), 1 + Math.floor(26 * next())];
  return event(TITLES[i % TITLES.length], i % 9 === 0 ? on(year, month) : i % 2 ? on(year, month, day) : on(year, month, day, 9 + (i % 9)));
});
const same = ["Ran into Theo outside the library", "Bought a lamp", "Coffee with Ana on the corner"].map((name) => event(name, on(2024, 3, 9, 9, 15)));
const items = [...life, ...same];
const photos = Array.from({ length: 50 }, (_, i): Picture => ({ id: `p${i}`, entryId: items[(i * 3) % items.length].id, place: i, ratio: 1 }));
const SCREENS = [[844, 390], [664, 390], [659, 393], [651, 390], [629, 375], [568, 320], [402, 874], [375, 667]] as const;
const views = function* (width: number) {
  for (let secPerPx = (20 * YEAR) / width; secPerPx > 40; secPerPx /= 1.15) for (const back of [60, 260, YEAR / secPerPx, (2.8 * YEAR) / secPerPx]) yield { center: add(NOW, -back * secPerPx), secPerPx, width } satisfies View;
};

describe.each([667, 664, 659, 651] as const)("two things of one date on a phone in a browser, %d px tall, with photos", (height) => {
  const [theo, coast, snow, kite, bread] = ["Ran into Theo outside the library", "Drove up the coast with Ana and the dog", "Snow", "Kite day", "Made bread"].map((name) => event(name, on(2026, 8, 15)));
  const old = event("Old", on(2001, 2, 3));
  const seen = (names: readonly Item[], pictured = old) => {
    const justAdded = names.at(-1)!;
    const prepared = prepare([...names, old], { zones, now: NOW, room: ROOMS[height], measure, photos: [{ id: "o", entryId: pictured.id, place: 0, ratio: 1 }], justAdded: justAdded.id });
    const { anchor } = prepared.own.find(({ item }) => item === justAdded)!;
    return { prepared, hangs: layout(prepared, { center: anchor, secPerPx: 300, width: 390 }, NOW).hangs.filter(({ opacity }) => opacity > 0.5) };
  };
  test.each([["long and long", theo, coast], ["long and short", theo, snow], ["short and long", snow, coast], ["short and short", kite, snow]])("%s: a name each, one under the other", (_, one, two) => {
    const { hangs } = seen([one, two]);
    expect(hangs.map(({ item, also, depth }) => [item, also, depth]).toSorted((a, b) => Number(a[2]) - Number(b[2]))).toEqual([[two, [], 0], [one, [], 1]]);
  });
  test("the third is the first to be counted, and what was just added has its own words", () => {
    const { hangs } = seen([theo, bread, coast]);
    expect(hangs.find(({ item }) => item === coast)!.also).toEqual([]);
    expect(hangs.find(({ item }) => item !== coast)!.text).toMatch(/ and 1 more$/);
  });
  // A long name takes both depths, and a short one of its date must not be left with the zooms that the long one leaves over.
  test("in a full life both are still there close in, whichever is long and whichever came first", () => {
    const next = random(5);
    for (let k = 0; k < 4; k++) {
      const date = on(2012 + Math.floor(next() * 14), 1 + Math.floor(next() * 12), 1 + Math.floor(next() * 26));
      const life = inventedLife(150, k + 2);
      for (const names of [["Made bread", coast.name], [coast.name, "Made bread"], [theo.name, coast.name]]) {
        const two = names.map((name) => event(name, date));
        const prepared = prepare([...life, ...two, old], { zones, now: NOW, room: ROOMS[height], measure, photos: [{ id: "o", entryId: old.id, place: 0, ratio: 1 }], justAdded: two[1].id });
        const { anchor } = prepared.own.find(({ item }) => item === two[1])!;
        const { hangs } = layout(prepared, { center: anchor, secPerPx: 200, width: 390 }, NOW);
        for (const one of two) expect([names, k, one.name, hangs.some(({ item, opacity }) => item === one && opacity > 0.5)]).toEqual([names, k, one.name, true]);
      }
    }
  });
  test("a long name by itself has its two lines", () => {
    expect(seen([coast]).hangs.map(({ widths }) => widths.length)).toEqual([2]);
  });
  test("one with a picture is written the same under it, and on the other side of the worker", () => {
    const { prepared } = seen([theo, coast], coast);
    const entry = prepared.own.find(({ item }) => item === coast)!;
    expect(entry.widths.length).toBe(1);
    expect(prepared.pictures!.placed[0].moment!.text).toBe(entry.text);
    const all = [theo, coast, old];
    expect(unpack(pack(prepared, all, [prepared.pictures!.placed[0].picture]), all, zones, [prepared.pictures!.placed[0].picture]).pictures!.placed[0].moment).toEqual(prepared.pictures!.placed[0].moment);
  });
});

test("on a tall screen two names of two lines stand further apart than their lines do", () => {
  const two = ["Ran into Theo outside the library", "Drove up the coast with Ana and the dog"].map((name) => event(name, on(2026, 8, 15)));
  const prepared = prepare([...two, ...items.slice(0, 1)], { zones, now: NOW, room: ROOMS[844], measure, photos: [{ id: "o", entryId: items[0].id, place: 0, ratio: 1 }] });
  const [over, under] = layout(prepared, { center: prepared.own.find(({ item }) => item === two[0])!.anchor, secPerPx: 300, width: 390 }, NOW).hangs.toSorted((a, b) => a.y - b.y);
  expect(under.y - footOf(over)).toBeGreaterThan(1.4 * (footOf(over) - over.y));
  expect(prepared.rows.pictures!.size).toBe(87);
});

describe.each(SCREENS)("%d px tall", (height, width) => {
  const room: Room = ROOMS[height];
  for (const theirs of [photos, []]) describe(theirs.length > 0 ? "with photos" : "without", () => {
    const prepared = prepare(items, { zones, now: NOW, room, measure, photos: theirs });
    const { rows } = prepared;

    test("every name is one box: none touches another, a hair runs through none, and none is in the pictures' place or the guidance's", () => {
      let wrapped = 0;
      for (const view of views(width)) {
        const { hangs, stacks } = layout(prepared, view, NOW);
        const boxes = [...hangs, ...stacks.flatMap(({ name }) => (name ? [name] : []))].map((name) => ({ ...name, top: name.y - 11 * name.size, foot: footOf(name) }));
        for (const a of boxes) {
          wrapped += Number(a.widths.length > 1);
          for (const { left, text, y } of linesOf(a)) if (left < a.left - 1e-6 || left + measure(text) * a.size > a.left + a.width + 1e-6 || y > a.foot + 1e-6) throw new Error(`${text} is out of its box`);
          for (const b of boxes) if (a !== b && a.opacity + b.opacity > 1.01 && a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.foot && b.top < a.foot) throw new Error(`${a.text} on ${b.text} at ${view.secPerPx}`);
        }
        for (const a of hangs) {
          // The last letters that reach under their line reach 4 px.
          expect(footOf(a) + 4 * a.size).toBeLessThan(rows.pictures ? rows.pictures.y - rows.pictures.size / 2 : height / 2 - room.bottom);
          const [first] = linesOf(a);
          if (a.hair > 0 && a.x >= 24 && a.x <= width - 24 && (a.x < first.left - 1 || a.x > first.left + measure(first.text) * a.size + 1)) throw new Error(`the hair of ${a.text} ends beside it`);
          for (const b of hangs) if (b.y > a.y && b.hair > 0 && b.x > a.left && b.x < a.left + a.width && a.opacity + b.opacity > 1.01) throw new Error(`a hair through ${a.text}`);
          for (const { x, hair } of stacks) if (hair > 0 && a.opacity > 0.5 && x > a.left && x < a.left + a.width) throw new Error(`a photo's hair through ${a.text}`);
        }
        for (const { name } of stacks) if (name) expect(footOf(name) + 4).toBeLessThanOrEqual(height / 2 - room.bottom + 1e-6);
      }
      expect(wrapped > 100).toBe(rows.lines === 2);
    });

    test("every moment is named or spoken for, several of one date too, and what was just added has its own name there", () => {
      const date = on(2019, 6);
      const trio = ["Made bread", "Read a book", "A long walk by the river", "Told Lee about the job", "Snow"].map((name) => event(name, date));
      for (const count of [2, 3, 5]) for (const others of [[], items]) for (const added of trio.slice(0, count)) {
        const all = [...others, ...trio.slice(0, count), event("Graduated", on(2013, 6, 14))];
        const own = prepare(all, { zones, now: NOW, room, measure, photos: theirs.length > 0 ? [{ id: "g", entryId: all.at(-1)!.id, place: 0, ratio: 1 }, ...(others.length > 0 ? theirs : [])] : [], justAdded: added.id }).own;
        const said = new Set(own.flatMap(({ item, also, place, pictured }) => (place ? [item.id, ...also.map(({ id }) => id)] : pictured !== null ? [item.id] : [])));
        expect(all.filter(({ id }) => !said.has(id)).map(({ name }) => name)).toEqual([]);
        expect(own.find(({ item }) => item.id === added.id)!.place).not.toBeNull();
      }
    });

    test("in a slow zoom none jumps", () => {
      // One that moves in from the edge gives way to the others there, and sooner.
      let before = new Map<string, number>();
      for (let secPerPx = YEAR / 4; secPerPx > 60; secPerPx /= 1.004) {
        const after: typeof before = new Map(layout(prepared, { center: add(NOW, -2 * YEAR), secPerPx, width }, NOW).hangs.filter(({ align }) => Math.abs(align - 0.5) < 1e-6).map(({ item, opacity }) => [item.id, opacity]));
        for (const [id, is] of after) if (Math.abs((before.get(id) ?? is) - is) > 0.12) throw new Error(`${id} jumped at ${secPerPx}, ${before.get(id)} to ${is}`);
        before = after;
      }
    });

    test("it breaks in one place, at every zoom and wherever one looks from", () => {
      const said = new Map<string, string>();
      for (const view of views(width)) {
        const { hangs, stacks } = layout(prepared, view, NOW);
        for (const [id, text] of [...hangs.map(({ item, text }) => [item.id, text]), ...stacks.flatMap(({ name, sheets: [top] }) => (name ? [[top.picture.entryId, name.text]] : []))]) {
          if ((said.get(id) ?? text) !== text) throw new Error(`${said.get(id)} became ${text}`);
          said.set(id, text);
        }
      }
      expect(said.size).toBeGreaterThan(20);
    });

    test("a finger on its last line opens it", () => {
      let found = 0;
      for (const view of views(width)) {
        const l = layout(prepared, view, NOW);
        for (const hang of l.hangs) if (hang.opacity > 0.9) {
          const { left, text, y } = linesOf(hang).at(-1)!;
          expect(hits(l, left + (measure(text) * hang.size) / 2, y - 3)).toEqual([{ hang }]);
          found++;
        }
        for (const stack of l.stacks) if (!stack.passing && stack.name && stack.name.opacity > 0.9) expect(hits(l, stack.name.left + stack.name.width / 2, footOf(stack.name) - 1)).toEqual([{ stack }]);
      }
      expect(found).toBeGreaterThan(50);
    });

    test("on another thread it is the same, with only the widths that were measured for it", () => {
      const widths = widthsOf(items.map(({ name }) => name), measure);
      const known = (text: string) => {
        const width = widths.get(text);
        if (width === undefined) throw new Error(`nobody measured "${text}"`);
        return width;
      };
      const there = prepare(items, { zones, now: NOW, room, measure: known, photos: theirs });
      expect(there.own.map(({ text, place }) => [text, place])).toEqual(prepared.own.map(({ text, place }) => [text, place]));
      const back = unpack(structuredClone(pack(there, items, theirs)), items, zones, theirs);
      for (const view of views(width)) expect(layout(back, view, NOW)).toEqual(layout(prepared, view, NOW));
    });
  });
});

test("with photos there are two lines on upright phones from 651 tall, also in a browser, and lower ones keep large pictures", () => {
  const rows = ([844, 667, 664, 659, 651, 629, 568] as const).map((height) => prepare(items, { zones, now: NOW, room: ROOMS[height], measure, photos }).rows);
  expect(rows.map(({ lines: count, pictures }) => [count, pictures!.size])).toEqual([[2, 87], [2, 81], [2, 80], [2, 78], [2, 75], [1, 87], [1, 75]]);
});

test("where two lines fit, and sideways on one long one, a name of ordinary length is whole", () => {
  for (const [height] of SCREENS) for (const theirs of [photos, []]) {
    if ((height === 568 || height === 629) && theirs.length > 0) continue;
    const { own } = prepare(items, { zones, now: NOW, room: ROOMS[height], measure: (text) => text.length * 5.7, photos: theirs });
    expect(own.filter(({ text, also, item }) => also.length === 0 && item.name.length < 42 && item.name.includes(" ") && text.includes("…")).map(({ text }) => text)).toEqual([]);
  }
  expect(WRAPS_PX * LARGEST).toBeLessThan(390 / 2);
});
