import { beforeEach, expect, test } from "bun:test";
import type { Entry, EntryContent } from "@/core/entry";
import type { SaveAnswer, Unsaved } from "../../entries-client";
import { arrive, settled, standHere, wait, ways, type Chosen, type Way } from "./on-its-way";

const content: EntryContent = { name: "Slow boat", timing: { start: { v: 1, from: { year: 2009 }, about: true }, end: null } };
const entry = { id: "a", ...content, version: 1 } as Entry;
const landed: SaveAnswer = { ok: true, entry };
const photo = (name: string): Chosen => ({ key: name, file: new File([name], name) });
const boat = photo("boat");

let drafts: Unsaved[];
let added: string[];
const owner = {
  entries: {
    unsaved: () => drafts,
    keep: (typed: Unsaved) => {
      const one = { ...typed, sent: typed.sent ?? [], draft: typed.draft ?? "new" };
      return (drafts = [...drafts.filter(({ draft }) => draft !== one.draft), one]), one;
    },
    discard: ({ draft }: { draft: string }) => void (drafts = drafts.filter((one) => one.draft !== draft)),
  } as unknown as Parameters<typeof arrive>[0]["entries"],
  album: { add: (_: string, files: readonly File[]) => added.push(...files.map(({ name }) => name)) },
};
function putUp(change: Partial<Way> = {}): Way {
  const way: Way = { content, sent: new Set([boat.file]), files: [boat], isApart: true, here: null, ...change };
  ways.set("d", way);
  return way;
}
beforeEach(() => {
  ways.clear();
  added = [];
  drafts = [{ id: "a", content, base: null, sent: [content], draft: "d", attempt: "2", photos: 1 }];
});

test("kept for later, and it lands: its photo comes along, once, and nothing is left to keep", () => {
  putUp();
  arrive(owner, "d", landed);
  arrive(owner, "d", landed);
  expect(added).toEqual(["boat"]);
  expect(drafts).toEqual([]);
  expect(ways.size).toBe(0);
});

test("thrown away on the screen it was opened on again: no photo follows", () => {
  putUp();
  standHere("d", () => {});
  // What throwing away does.
  ways.delete("d");
  drafts = [];
  arrive(owner, "d", landed);
  expect(added).toEqual([]);
});

test("thrown away in another tab: no photo follows", () => {
  putUp();
  drafts = [];
  arrive(owner, "d", landed);
  expect(added).toEqual([]);
});

test("left open by someone who was signed out: saving took the draft along, and the photo still comes", () => {
  putUp({ isApart: false });
  drafts = [];
  arrive(owner, "d", landed);
  expect(added).toEqual(["boat"]);
});

test("opened again it has its photos, and closed again it keeps what is picked by then", () => {
  const way = putUp();
  const told: SaveAnswer[] = [];
  const leave = standHere("d", (answer) => told.push(answer));
  way.here!(landed);
  expect(told).toEqual([landed]);
  leave([boat, photo("later")]);
  expect(way.here).toBeNull();
  arrive(owner, "d", landed);
  // Only what was put up goes to the line. The other one waits with a change of it.
  expect(added).toEqual(["boat"]);
  expect(drafts).toMatchObject([{ base: entry, sent: [], photos: 1 }]);
  expect(ways.get("d")!.files.map(({ key }) => key)).toEqual(["later"]);
});

test("a photo that was left out meanwhile does not come", () => {
  putUp({ files: [] });
  arrive(owner, "d", landed);
  expect(added).toEqual([]);
});

test("words written since stay, as a change of what landed", () => {
  putUp();
  drafts = [{ ...drafts[0], content: { ...content, words: "And more." } }];
  arrive(owner, "d", landed);
  expect(added).toEqual(["boat"]);
  expect(drafts).toMatchObject([{ content: { words: "And more." }, base: entry, sent: [] }]);
});

test("refused, it is still kept with its photos, and is no longer said to be on the line", () => {
  putUp();
  arrive(owner, "d", { ok: false, error: "signed_out", message: "", unsaved: { ...drafts[0], sent: [] } });
  expect(drafts).toMatchObject([{ sent: [] }]);
  expect(ways.get("d")!.files).toEqual([boat]);
  expect(added).toEqual([]);
});

test("photos without a date wait in one pile, each once, however often some are left, and leave it when they go up", async () => {
  const [sky, sea, rain] = [photo("sky"), photo("sea"), photo("rain")];
  const isSame = async (a: File, b: File) => (await a.text()) === (await b.text());
  const pile = () => drafts.filter(({ draft }) => draft !== "d").map(({ draft, photos }) => [photos, ways.get(draft)!.files.map(({ key }) => key)]);
  await wait(owner.entries, [sky, sea], [], content.timing, isSame);
  expect(pile()).toEqual([[2, ["sky", "sea"]]]);
  expect(drafts.at(-1)).toMatchObject({ content: { name: "" }, base: null, chosen: false });
  // The same photo again, picked anew.
  await wait(owner.entries, [photo("sky"), rain], [], content.timing, isSame);
  expect(pile()).toEqual([[3, ["sky", "sea", "rain"]]]);
  await wait(owner.entries, [], [photo("sea").file], content.timing, isSame);
  expect(pile()).toEqual([[2, ["sky", "rain"]]]);
  await wait(owner.entries, [], [sky.file, rain.file], content.timing, isSame);
  expect([pile(), drafts.length]).toEqual([[], 1]);
});

test("photos whose files went with an earlier page are no longer waited for once they were picked again, and the others are", async () => {
  const left = (count: number, marks: string[], change: Partial<Unsaved> = {}): Unsaved =>
    ({ id: "p", content: { name: "", timing: content.timing }, base: null, sent: [], draft: "p", attempt: "1", photos: count, marks, chosen: false, ...change });
  const after = (one: Unsaved, ...marks: string[]) => {
    drafts = [one];
    settled(owner.entries, new Set(marks));
    return drafts.map(({ photos }) => photos);
  };
  expect(after(left(2, ["sky", "sea"]), "sky", "rain")).toEqual([1]);
  expect(after(drafts[0], "sea")).toEqual([]);
  // One of them could not be read, so nobody can say that it was picked again.
  expect(after(left(3, ["sky", "sea"]), "sky", "sea")).toEqual([1]);
  expect(after(left(2, []), "sky")).toEqual([2]);
  // Something was said, or may have landed.
  for (const change of [{ content }, { when: "that summer" }, { base: entry }, { sent: [content] }]) expect(after(left(1, ["sky"], change), "sky")).toEqual([1]);
  // Left without a date once more: one pile, and not two.
  drafts = [left(2, ["sky", "sea"])];
  await wait(owner.entries, [{ ...photo("sky"), mark: "sky" }], [], content.timing, async () => false);
  expect(drafts.map(({ photos, marks }) => [photos, marks])).toEqual([[1, ["sky"]], [1, ["sea"]]]);
  // The files of that one are here, and it answers for itself.
  settled(owner.entries, new Set(["sky", "sea"]));
  expect(drafts.map(({ marks }) => marks)).toEqual([["sky"]]);
});
