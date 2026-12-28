import { beforeEach, expect, test } from "bun:test";
import type { Photo } from "@/core/photo";
import type { Unsent } from "../photos-client";
import { createAlbum } from "./album";

const photo = (id: string, entryId: string, place: number, version = 1): Photo =>
  ({ id, entryId, place, version, type: "image/jpeg", bytes: 1, width: 4, height: 3, changedAt: "" });
const failure = (error: string) => ({ ok: false as const, error, message: error });
const soon = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

let items: Map<string, string>;
let unsent: Unsent[];
/** What happens to each photo sent, in turn. */
let fates: ("ok" | "unreachable" | "photo_unreadable" | "hangs")[];
let calls: string[];
let there: Photo[];
let loads: number;
let offline: boolean;
/** The pages that are open, and who waits for each to close. */
let open: Map<string, (() => void)[]>;
beforeEach(() => {
  open = new Map();
  offline = false;
  [items, unsent, fates, calls, there, loads] = [new Map(), [], [], [], [], 0];
});

function album(userId = "ada") {
  const send = async (one: Unsent) => {
    const fate = fates.shift() ?? "ok";
    if (fate === "hangs") await new Promise(() => {});
    if (fate !== "ok") return { ...failure(fate), unsent: one };
    unsent = unsent.filter((other) => other !== one);
    return { ok: true as const, photo: photo(one.id, one.entryId, one.place) };
  };
  return createAlbum({
    userId,
    storage: {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => void items.set(key, value),
      removeItem: (key) => void items.delete(key),
      key: (i) => [...items.keys()][i] ?? null,
      get length() {
        return items.size;
      },
    },
    hold: (name) => void open.set(name, []),
    whenFree(name, _, then) {
      const waiting = open.get(name);
      if (waiting) waiting.push(then);
      else then();
    },
    load: async (url) => {
      loads++;
      return new Blob([url]);
    },
    client: {
      look: async () => ({ ok: true, small: new Blob(["small"]), facts: { type: "image/jpeg", bytes: 1, width: 4, height: 3 } }),
      add(file, entryId, place) {
        const one = { id: `p${place}`, entryId, place, file };
        unsent.push(one);
        calls.push(`add ${place}`);
        return send(one);
      },
      retry(one) {
        calls.push(`retry ${one.place}`);
        return send(one);
      },
      async discard(one) {
        calls.push(`discard ${one.place}`);
        if (offline) return failure("unreachable");
        unsent = unsent.filter(({ id }) => id !== one.id);
        return { ok: true };
      },
      unsent: () => unsent,
      remove: async (id) => ({ ok: true, deleted: { id, deletedAt: "" } }),
      changes: async () => ({ ok: true, photos: there, deleted: [], next: "1" }),
      async links(_, ids) {
        calls.push(`links ${ids.join()}`);
        return { ok: true, links: Object.fromEntries(ids.map((id) => [id, { url: id, until: "" }])) };
      },
    },
  });
}
/** Every page is closed, without a word to any of them. */
const closePages = () => {
  const waiting = [...open.values()].flat();
  open = new Map();
  for (const then of waiting) then();
};
const file = () => new Blob(["x"]);
const idsOf = (of: ReturnType<typeof album>, entryId: string) => (of.get().photos.get(entryId) ?? []).map(({ id }) => id);

test("photos go after the ones that are there, in the order they were picked", async () => {
  there = [photo("old", "e", 1.5)];
  const mine = album();
  await mine.refresh();
  mine.add("e", [file(), file()]);
  expect(mine.get().sending.map(({ place }) => place)).toEqual([2, 3]);
  await soon();
  expect(idsOf(mine, "e")).toEqual(["old", "p2", "p3"]);
  expect(mine.get().sending).toEqual([]);
});

test("the network's failures are tried again by themselves, and a bad file is not", async () => {
  fates = ["unreachable", "photo_unreadable"];
  const mine = album();
  mine.add("e", [file(), file()]);
  await soon();
  expect(mine.get().sending.map(({ problem }) => problem)).toEqual(["unreachable", "photo_unreadable"]);
  await mine.refresh();
  await soon();
  expect(calls).toEqual(["add 1", "add 2", "retry 1"]);
  expect(mine.get().sending.length).toBe(1);
  await mine.drop(mine.get().sending[0].key);
  expect([mine.get().sending, unsent]).toEqual([[], []]);
});

test("a photo left out while offline is never added when the connection is back", async () => {
  fates = ["unreachable"];
  const mine = album();
  mine.add("e", [file()]);
  await soon();
  offline = true;
  await mine.drop(mine.get().sending[0].key);
  expect(mine.get().sending[0].problem).toBe("unreachable");
  offline = false;
  await mine.refresh();
  await soon();
  expect([calls, mine.get().sending, idsOf(mine, "e")]).toEqual([["add 1", "discard 1", "discard 1"], [], []]);
});

test("the next visit knows what a closed page cut off", async () => {
  fates = ["ok", "hangs", "hangs"];
  album().add("e", [file(), file(), file()]);
  await soon();
  closePages();
  const next = album();
  expect(next.get().lost).toEqual([{ entryId: "e", count: 2 }]);
  expect(album("grace").get().lost).toEqual([]);
  next.forgetLost("e");
  closePages();
  expect(album().get().lost).toEqual([]);
});

test("what another open page is still sending is not lost until that page closes", async () => {
  fates = ["ok", "hangs"];
  album().add("e", [file(), file()]);
  await soon();
  const other = album();
  expect(other.get().lost).toEqual([]);
  closePages();
  expect(other.get().lost).toEqual([{ entryId: "e", count: 1 }]);
});

test("hearing about one entry leaves the others' news alone, and an erased one has none", () => {
  fates = ["hangs", "hangs", "hangs"];
  const first = album();
  for (const entry of ["e", "f", "g"]) first.add(entry, [file()]);
  closePages();
  const next = album();
  next.forgetLost("e");
  next.entryGone("g");
  expect(next.get().lost).toEqual([{ entryId: "f", count: 1 }]);
  closePages();
  expect(album().get().lost).toEqual([{ entryId: "f", count: 1 }]);
});

test("a small copy is loaded once, links are asked for together, and one made here is not loaded", async () => {
  there = [photo("a", "e", 1), photo("b", "e", 2)];
  const mine = album();
  await mine.refresh();
  const [first, , again] = await Promise.all([mine.small("a"), mine.small("b"), mine.small("a")]);
  expect(first).toBe(again);
  expect([loads, calls]).toEqual([2, ["links a,b"]]);
  mine.add("e", [file()]);
  await soon();
  await mine.small("p3");
  expect(loads).toBe(2);
});

test("an entry that is erased takes its photos along, sent or not", async () => {
  there = [photo("a", "e", 1), photo("b", "f", 1)];
  fates = ["hangs"];
  const mine = album();
  await mine.refresh();
  mine.add("e", [file()]);
  mine.entryGone("e");
  expect([idsOf(mine, "e"), idsOf(mine, "f"), mine.get().sending, unsent]).toEqual([[], ["b"], [], []]);
});

test("after signing out nothing more is taken in", async () => {
  const mine = album();
  mine.add("e", [file()]);
  mine.stop();
  await soon();
  expect(idsOf(mine, "e")).toEqual([]);
  // And what is added too late is told to them the next time.
  closePages();
  mine.add("f", [file()]);
  expect(album().get().lost).toContainEqual({ entryId: "f", count: 1 });
});
