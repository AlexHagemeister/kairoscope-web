import { expect, test } from "bun:test";
import { learn, NOTHING_KNOWN, type Entry } from "./index";

const entry = (id: string, version: number, name = `${id} ${version}`): Entry =>
  ({ id, version, name, timing: { start: "unknown", end: "ongoing" }, changedAt: "2026-01-01T00:00:00.000Z" });
const deleted = (id: string) => ({ id, deletedAt: "2026-01-01T00:00:00.000Z" });
const names = (known: typeof NOTHING_KNOWN) => [...known.entries.values()].map((e) => e.name).sort();

test("the higher version wins, whichever comes first", () => {
  const first = learn(NOTHING_KNOWN, { entries: [entry("a", 2), entry("b", 1)], deleted: [] });
  expect(names(learn(first, { entries: [entry("a", 1), entry("b", 3)], deleted: [] }))).toEqual(["a 2", "b 3"]);
});

test("what is deleted stays deleted", () => {
  const first = learn(NOTHING_KNOWN, { entries: [entry("a", 1), entry("b", 1)], deleted: [] });
  const second = learn(first, { entries: [], deleted: [deleted("a")] });
  expect(names(second)).toEqual(["b 1"]);
  expect(learn(second, { entries: [entry("a", 9)], deleted: [] })).toBe(second);
  expect(names(first)).toEqual(["a 1", "b 1"]);
});

test("nothing new changes nothing", () => {
  const known = learn(NOTHING_KNOWN, { entries: [entry("a", 1)], deleted: [deleted("z")] });
  expect(learn(known, { entries: [entry("a", 1)], deleted: [deleted("z")] })).toBe(known);
});
