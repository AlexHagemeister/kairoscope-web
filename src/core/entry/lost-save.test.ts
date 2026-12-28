import { expect, test } from "bun:test";
import { goesWithDraft, isOwnSave, withSent, type Entry, type EntryContent } from "./index";

const named = (name: string): EntryContent => ({ name, timing: { start: { v: 1, from: { year: 2009, month: 6 }, about: true }, end: null } });

test("what this device sent is its own, whatever order the keys come back in, and anything else is someone's change", () => {
  const sent = withSent(withSent([], named("Rain")), named("Hail"));
  const back: EntryContent = { timing: { end: null, start: { about: true, from: { month: 6, year: 2009 }, v: 1 } }, name: "Rain" };
  expect([isOwnSave(back, sent), isOwnSave(named("Snow"), sent), isOwnSave({ ...back, words: "More" }, sent)]).toEqual([true, false, false]);
});

test("the first and the last four are remembered, each once, the newest last", () => {
  const sent = ["1", "2", "3", "4", "5", "6", "4"].reduce((all, name) => withSent(all, named(name)), [] as EntryContent[]);
  expect(sent.map(({ name }) => name)).toEqual(["1", "3", "5", "6", "4"]);
});

test("only something new that was sent goes with its draft, and only while nobody made anything else of it", () => {
  const entry = (version: number, name = "Rain"): Entry => ({ ...named(name), id: "a", version, changedAt: "" });
  const sent = [named("Rain")];
  const goes = {
    "new, never sent": goesWithDraft({ base: null, sent: [] }),
    "new, not on the server yet": goesWithDraft({ base: null, sent }),
    "new, landed": goesWithDraft({ base: null, sent }, entry(3)),
    "new, on top of its own lost save": goesWithDraft({ base: entry(3), own: 3, sent }, entry(4)),
    "new, changed by someone": goesWithDraft({ base: null, sent }, entry(4, "Hail")),
    "new, put on top of someone's": goesWithDraft({ base: entry(4), own: 3, sent }, entry(5)),
    "a change, landed": goesWithDraft({ base: entry(3, "Hail"), sent }, entry(4)),
    "a change, not on the server": goesWithDraft({ base: entry(3), sent }),
  };
  expect(Object.entries(goes).filter(([, does]) => does).map(([what]) => what)).toEqual([
    "new, not on the server yet", "new, landed", "new, on top of its own lost save",
  ]);
});
