import { expect, test } from "bun:test";
import { learn, NOTHING_KNOWN, type Entry, type Known } from "./index";

const entry = (id: string, version: number, name = `${id} ${version}`): Entry =>
  ({ id, version, name, timing: { start: "unknown", end: "ongoing" }, changedAt: "2026-01-01T00:00:00.000Z" });
const deleted = (id: string) => ({ id, deletedAt: "2026-01-01T00:00:00.000Z" });
const names = (known: Known<Entry>) => [...known.items.values()].map((e) => e.name).sort();

test("the higher version wins, whichever comes first", () => {
  const first = learn<Entry>(NOTHING_KNOWN, [entry("a", 2), entry("b", 1)], []);
  expect(names(learn(first, [entry("a", 1), entry("b", 3)], []))).toEqual(["a 2", "b 3"]);
});

test("what is deleted stays deleted", () => {
  const first = learn<Entry>(NOTHING_KNOWN, [entry("a", 1), entry("b", 1)], []);
  const second = learn(first, [], [deleted("a")]);
  expect(names(second)).toEqual(["b 1"]);
  expect(learn(second, [entry("a", 9)], [])).toBe(second);
  expect(names(first)).toEqual(["a 1", "b 1"]);
});

test("nothing new changes nothing", () => {
  const known = learn<Entry>(NOTHING_KNOWN, [entry("a", 1)], [deleted("z")]);
  expect(learn(known, [entry("a", 1)], [deleted("z")])).toBe(known);
});
