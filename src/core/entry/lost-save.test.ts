import { expect, test } from "bun:test";
import { isOwnSave, withSent, type EntryContent } from "./index";

const named = (name: string): EntryContent => ({ name, timing: { start: { v: 1, from: { year: 2009, month: 6 }, about: true }, end: null } });

test("what this device sent is its own, whatever order the keys come back in, and anything else is someone's change", () => {
  const sent = withSent(withSent([], named("Rain")), named("Hail"));
  const back: EntryContent = { timing: { end: null, start: { about: true, from: { month: 6, year: 2009 }, v: 1 } }, name: "Rain" };
  expect([isOwnSave(back, sent), isOwnSave(named("Snow"), sent), isOwnSave({ ...back, words: "More" }, sent)]).toEqual([true, false, false]);
});

test("the last five are remembered, each once, the newest last", () => {
  const sent = ["1", "2", "3", "4", "5", "6", "4"].reduce((all, name) => withSent(all, named(name)), [] as EntryContent[]);
  expect(sent.map(({ name }) => name)).toEqual(["2", "3", "5", "6", "4"]);
});
