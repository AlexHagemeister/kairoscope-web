import { expect, test } from "bun:test";
import type { Group, Layout, Mark, Stack } from "@/core/layout";
import { between, NO_LAYOUT } from "./settle";

const mark = (id: string, y: number, center = 100): Mark => ({
  item: { id, kind: "own", name: id, timing: { start: "unknown", end: "ongoing" } },
  span: false, lane: 0, y, left: center - 3, right: center + 3, stops: [], dot: 1, center, size: 1, opacity: 1,
  name: { text: id, left: center, width: 40, opacity: 1, size: 1 },
});
const group = (count: number, x: number): Group => ({ count, passing: false, x, y: -90, width: 22, height: 22, size: 1, left: x, right: x, opacity: 1, ranges: [[0, count]] });
const of = (marks: Mark[], groups: Group[] = []): Layout => ({ marks, groups, stacks: [], specks: [], more: null });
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

test("a number that did not change does not blink", () => {
  const { groups } = between(of([], [group(4, 50), group(7, 200)]), of([], [group(4, 50), group(8, 200)]), 0.5);
  expect(groups.map((g) => [g.count, g.opacity, g.passing])).toEqual([[7, 0.5, true], [4, 1, false], [8, 0.5, false]]);
});

test("a first look comes in from nothing", () => {
  expect(seen(between(NO_LAYOUT, of([mark("a", -100)]), 0.5))).toEqual({ a: [-100, 0.5] });
});

test("a moment that was just placed with its photo sinks from the line, name and all", () => {
  const picture = { id: "p", entryId: "lunch", place: 1, ratio: 1 };
  const stack: Stack = {
    count: 1, passing: false, x: 100, y: 130, size: 80, sheets: [{ picture, width: 80, depth: 0, opacity: 1 }], cover: 80, counted: 0, clear: 1, ranges: [[0, 1]],
    name: { text: "lunch", left: 80, width: 40, y: 190, opacity: 1, size: 1 },
  };
  const { stacks: [half] } = between(NO_LAYOUT, { ...NO_LAYOUT, stacks: [stack] }, 0.5, "lunch");
  expect([half.y, half.sheets[0].opacity, half.name!.opacity]).toEqual([65, 0.5, 0]);
  expect(between(NO_LAYOUT, { ...NO_LAYOUT, stacks: [stack] }, 0.5).stacks[0].y).toBe(130);
});

test("photos slide down for a first lane over them, picture, name, and size together", () => {
  const picture = { id: "p", entryId: "lunch", place: 1, ratio: 1 };
  const at = (y: number, size: number): Layout => ({ ...NO_LAYOUT, stacks: [{
    count: 1, passing: false, x: 100, y, size, sheets: [{ picture, width: size, depth: 0, opacity: 1 }], cover: size, counted: 0, clear: 1, ranges: [[0, 1]],
    name: { text: "lunch", left: 80, width: 40, y: y + size / 2 + 17, opacity: 1, size: 1 },
  }] });
  const { stacks: [half] } = between(at(130, 80), at(160, 70), 0.5);
  expect([half.y, half.size, half.sheets[0].width, half.cover, half.name!.y]).toEqual([145, 75, 75, 75, 145 + 37.5 + 17]);
});

test("the words for how many more go where they were and come where they will be, and never cross the screen", () => {
  const more = (left: number, y: number, count = 3) => ({ ...NO_LAYOUT, more: { count, name: null, left, width: 80, y, opacity: 0.8 } });
  const seenAt = (t: number, to = more(294, 90)) => {
    const { left, opacity } = between(more(16, 200), to, t).more!;
    return [left, Math.round(opacity * 100) / 100];
  };
  expect([0, 0.25, 0.5, 0.75].map((t) => seenAt(t))).toEqual([[16, 0.8], [16, 0.4], [294, 0], [294, 0.4]]);
  expect(seenAt(0.5, more(16, 200, 4))).toEqual([16, 0.8]);
});

test("a speck that stays does not blink as others come and go", () => {
  const at = (...xs: number[]): Layout => ({ ...NO_LAYOUT, specks: xs.map((x) => ({ x, width: 0, crowd: 1, opacity: 1, range: [0, 1] })) });
  expect(between(at(50, 100), at(100, 200), 0.25).specks.map(({ x, opacity }) => [x, opacity])).toEqual([[50, 0.75], [100, 1], [200, 0.25]]);
});
