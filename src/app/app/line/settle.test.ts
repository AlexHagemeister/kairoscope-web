import { expect, test } from "bun:test";
import type { Hang, Layout, Mark, Stack } from "@/core/layout";
import { between, NO_LAYOUT } from "./settle";

const mark = (id: string, y: number, center = 100): Mark => ({
  item: { id, kind: "own", name: id, timing: { start: "unknown", end: "ongoing" } },
  span: false, lane: 0, y, left: center - 3, right: center + 3, stops: [], dot: 1, center, size: 1, opacity: 1,
  name: { text: id, left: center, width: 40, opacity: 1, size: 1 },
});
const hang = (id: string, x: number): Hang => ({ item: mark(id, 0).item, also: [], depth: 0, x, text: id, widths: [40], align: 0.5, left: x - 20, width: 40, y: 90, size: 1, opacity: 1, hair: 1 });
const of = (marks: Mark[], hangs: Hang[] = []): Layout => ({ ...NO_LAYOUT, marks, hangs });
const seen = (l: Layout) => Object.fromEntries(l.marks.map((m) => [m.item.id, [m.y, m.opacity]]));

test("what stays slides to its new lane, what is new comes, and what is gone goes", () => {
  const [from, to] = [of([mark("stays", -100), mark("goes", -128)]), of([mark("stays", -156), mark("comes", -100)])];
  expect(seen(between(from, to, 0))).toEqual({ stays: [-100, 1], goes: [-128, 1], comes: [-100, 0] });
  expect(seen(between(from, to, 0.5))).toEqual({ stays: [-128, 1], goes: [-128, 0.5], comes: [-100, 0.5] });
  expect(between(from, to, 1)).toBe(to);
});

test("one whose date changed fades out there and in here", () => {
  const { marks } = between(of([mark("a", -100, 50)]), of([mark("a", -100, 300)]), 0.25);
  expect(marks.map((m) => [m.center, m.opacity])).toEqual([[50, 0.75], [300, 0.25]]);
});

test("a name that stays does not blink, and one just placed comes down from the line", () => {
  const at = (placed: string | null) => between(of([], [hang("stays", 50), hang("goes", 200)]), of([], [hang("stays", 50), hang("comes", 300)]), 0.5, placed).hangs.map(({ item, y, opacity }) => [item.id, y, opacity]);
  expect(at(null)).toEqual([["goes", 90, 0.5], ["stays", 90, 1], ["comes", 90, 0.5]]);
  expect(at("comes")[2]).toEqual(["comes", 45, 0]);
});

test("a first look comes in from nothing", () => {
  expect(seen(between(NO_LAYOUT, of([mark("a", -100)]), 0.5))).toEqual({ a: [-100, 0.5] });
});

test("a moment that was just placed with its photo sinks from the line, name and all", () => {
  const picture = { id: "p", entryId: "lunch", place: 1, ratio: 1 };
  const stack: Stack = {
    count: 1, passing: false, x: 100, y: 130, size: 80, sheets: [{ picture, width: 80, depth: 0, opacity: 1 }], cover: 80, counted: 0, hair: 1, naming: 1, ranges: [[0, 1]],
    name: { text: "lunch", widths: [40], align: 0.5, left: 80, width: 40, y: 190, opacity: 1, size: 1 },
  };
  const { stacks: [half] } = between(NO_LAYOUT, { ...NO_LAYOUT, stacks: [stack] }, 0.5, "lunch");
  expect([half.y, half.sheets[0].opacity, half.name!.opacity]).toEqual([65, 0.5, 0]);
  expect(between(NO_LAYOUT, { ...NO_LAYOUT, stacks: [stack] }, 0.5).stacks[0].y).toBe(130);
});

test("photos slide down for a first lane over them, picture, name, and size together", () => {
  const picture = { id: "p", entryId: "lunch", place: 1, ratio: 1 };
  const at = (y: number, size: number): Layout => ({ ...NO_LAYOUT, stacks: [{
    count: 1, passing: false, x: 100, y, size, sheets: [{ picture, width: size, depth: 0, opacity: 1 }], cover: size, counted: 0, hair: 1, naming: 1, ranges: [[0, 1]],
    name: { text: "lunch", widths: [40], align: 0.5, left: 80, width: 40, y: y + size / 2 + 17, opacity: 1, size: 1 },
  }] });
  const { stacks: [half] } = between(at(130, 80), at(160, 70), 0.5);
  expect([half.y, half.size, half.sheets[0].width, half.cover, half.name!.y]).toEqual([145, 75, 75, 75, 145 + 37.5 + 17]);
});

test("the words for how many more go where they were and come where they will be, and never cross the screen", () => {
  const more = (left: number, y: number, count = 3) => ({ ...NO_LAYOUT, more: { count, left, width: 80, y, opacity: 0.8 } });
  const seenAt = (t: number, to = more(294, 90)) => {
    const { left, opacity } = between(more(16, 200), to, t).more!;
    return [left, Math.round(opacity * 100) / 100];
  };
  expect([0, 0.25, 0.5, 0.75].map((t) => seenAt(t))).toEqual([[16, 0.8], [16, 0.4], [294, 0], [294, 0.4]]);
  expect(seenAt(0.5, more(16, 200, 4))).toEqual([16, 0.8]);
});

test("a speck that stays does not blink as others come and go", () => {
  const at = (...xs: number[]): Layout => ({ ...NO_LAYOUT, specks: xs.map((x) => ({ x, width: 0, crowd: 1, dense: 0, moment: 0, opacity: 1, range: [0, 1] })) });
  expect(between(at(50, 100), at(100, 200), 0.25).specks.map(({ x, opacity }) => [x, opacity])).toEqual([[50, 0.75], [100, 1], [200, 0.25]]);
});
