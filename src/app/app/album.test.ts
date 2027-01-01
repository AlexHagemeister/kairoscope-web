import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Photo } from "@/core/photo";
import type { EntryTiming } from "@/core/time";
import type { Outgoing } from "../photos-client";
import { type AlbumStore, type BareEntries, createAlbum, NO_ENTRY } from "./album";
import { createTestClock } from "./test-clock";

const photo = (id: string, entryId: string, place: number, version = 1): Photo =>
  ({ id, entryId, place, version, type: "image/jpeg", bytes: 1, width: 4, height: 3, fullKept: true, changedAt: "" });
const failure = (error: string) => ({ ok: false as const, error, message: error });
const clock = createTestClock();
const soon = (ms = 5) => clock.pass(ms);
type Client = Parameters<typeof createAlbum>[0]["client"];
/** Every album of this test. */
const albums: AlbumStore[] = [];
afterEach(async () => {
  for (const one of albums.splice(0)) one.stop();
  await clock.stop();
});

let items: Map<string, string>;
/** What happens to each photo sent, in turn. */
let fates: ("ok" | "unreachable" | "photo_unreadable" | "deleted" | "hangs" | "unavailable" | "not_stored")[];
let calls: string[];
let there: Photo[];
let loads: number;
/** What reading what is new is refused with, in turn. */
let refusals: string[];
/** Uploads open now, and the most there ever were. */
let [busy, most] = [0, 0];
let offline: boolean;
/** Files that were read once, and cannot be any more. */
let lostFiles: Set<Blob>;
/** Each file made here says something else. */
let files: number;
/** Photos get the IDs that are asked for, and not ones a test can read. Then the server keeps what it was sent, too. */
let usesIds: boolean;
let slow: boolean;
/** Each photo takes a few ms, and stops when it is told to. */
let slowly: boolean;
/** This page has not heard what is deleted. */
let forgetful: boolean;
/** The server hears of a photo before it has arrived. */
let known: boolean;
let refused: number;
/** What the album said was picked again. */
let settled: string[];
/** The pages that are open, and who waits for each to close. */
let open: Map<string, (() => void)[]>;
/** The entries of photos by themselves that the server has, and those that say something by now. */
let bare: Set<string>;
let named: Set<string>;
/** The entries something is typed for that is not saved. */
let drafts: Set<string>;
/** The entries that are deleted. */
let erased: Set<string>;
/** Those with a photo the server still waits for. */
let awaited: Set<string>;
const moment: EntryTiming = { start: { v: 1, from: { year: 2009, month: 6, day: 14 }, about: false }, end: null };
beforeEach(() => {
  clock.start();
  [bare, named, drafts, awaited, erased] = [new Set(), new Set(), new Set(), new Set(), new Set()];
  files = 0;
  settled = [];
  lostFiles = new Set();
  slowly = forgetful = false;
  usesIds = false;
  open = new Map();
  offline = slow = known = false;
  refused = 0;
  [refusals, busy, most] = [[], 0, 0];
  [items, fates, calls, there, loads] = [new Map(), [], [], [], 0];
});

function album(userId = "ada", againMs = 60_000) {
  const send = async ({ id, entryId, place, file }: Outgoing, signal?: AbortSignal) => {
    const fate = fates.shift() ?? "ok";
    most = Math.max(most, ++busy);
    if (fate === "hangs") await clock.held(new Promise((stop) => signal?.addEventListener("abort", stop)));
    await clock.held(new Promise((done) => setTimeout(done, slowly ? 5 : 0)));
    busy--;
    if (signal?.aborted) return failure("stopped");
    if (fate !== "ok") return failure(fate);
    const its = usesIds ? id : bare.has(entryId) ? `p of ${entryId}` : `p${place}`;
    const kept = { ...photo(its, entryId, place), ...(usesIds && { bytes: file.size }) };
    if (usesIds) there.push(kept);
    return { ok: true as const, photo: kept };
  };
  const mine: AlbumStore = createAlbum({
    userId,
    againMs,
    onSettled: (marks) => settled.push(...marks),
    mostHeld: 150,
    onStale: () => refused++,
    bareEntries: clock.watched<BareEntries>({
      hasDraft: (id) => drafts.has(id),
      stateOf: (id) => forgetful ? "free" : erased.has(id) ? "gone" : named.has(id) ? "says" : bare.has(id) ? "bare" : "free",
      async make(id, timing) {
        calls.push("make");
        if (offline) return failure("unreachable");
        if (erased.has(id)) return failure("deleted");
        bare.add(id);
        return { ok: true, entry: { id, name: named.has(id) ? "said" : "", timing, version: 1, changedAt: "" } };
      },
      async drop(id) {
        calls.push("drop");
        if (offline) return "unreachable";
        if (named.has(id)) return "kept";
        if (awaited.has(id) || there.some((one) => one.entryId === id)) return "photo";
        bare.delete(id);
        erased.add(id);
        // As person.ts does.
        mine.entryGone(id);
        return "gone";
      },
    }),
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
    load: async (url, signal) => {
      loads++;
      if (slow) await new Promise((_, stop) => signal!.addEventListener("abort", stop));
      return new Blob([url]);
    },
    client: clock.watched<Client>({
      look: async (file) => file.size === 0 ? failure("photo_unreadable") : ({ ok: true, small: new Blob(["small"]), facts: { type: "image/jpeg", bytes: 1, width: 4, height: 3 } }),
      glance: async (file) => file.size === 0 ? failure("photo_unreadable") : ({ ok: true, type: "image/jpeg", size: { width: 4, height: 3 }, print: await file.text() }),
      sameFile: async (a, b) => (await a.text()) === (await b.text()),
      idFor: async (one, entryId, nth) => (lostFiles.has(one) ? null : idOf(one, entryId, nth)),
      markOf: async (one) => (one.size === 0 ? null : one.text()),
      aloneIdFor: async ({ print }, nth = 0) => `alone ${print} ${nth}`,
      add(one, onProgress, signal) {
        if (known) onProgress?.(0);
        calls.push(`add ${one.place}`);
        return send(one, signal);
      },
      async giveUp(id) {
        calls.push("give up");
        if (offline) return failure("unreachable");
        const kept = there.find((one) => one.id === id);
        return kept ? { ok: true, deleted: null, photo: kept } : { ok: true, deleted: { id, deletedAt: "" } };
      },
      remove: async (id) => ({ ok: true, deleted: { id, deletedAt: "" } }),
      async changes(since) {
        calls.push(`changes ${since}`);
        const refusal = refusals.shift();
        return refusal ? failure(refusal) : { ok: true, photos: since ? [] : there, deleted: [], next: "1" };
      },
      async links(_, ids) {
        calls.push(`links ${ids.join()}`);
        return { ok: true, links: Object.fromEntries(ids.map((id) => [id, { url: id, until: "" }])) };
      },
    }),
  });
  albums.push(mine);
  return mine;
}
/** Every page is closed, without a word to any of them. */
const closePages = () => {
  const waiting = [...open.values()].flat();
  open = new Map();
  for (const then of waiting) then();
};
const file = () => new Blob([`x${files++}`]);
/** As long as a real one up to where it says that it was worked out. */
const idOf = async (one: Blob, entryId: string, nth = 0) => `photo---------8 ${await one.text()} ${entryId} ${nth}`;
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
  expect(mine.get().sending.map(({ turn }) => turn)).toEqual(["missed", "failed"]);
  expect(mine.get().sending[1].problem).toBe("photo_unreadable");
  await mine.refresh();
  await soon();
  expect(calls.filter((call) => !call.startsWith("changes"))).toEqual(["add 1", "add 2", "add 1"]);
  expect(mine.get().sending.length).toBe(1);
  mine.drop(mine.get().sending[0].key);
  await soon();
  expect(mine.get().sending).toEqual([]);
});

test("twenty photos go two at a time, in the order they were picked", async () => {
  const mine = album();
  mine.add("e", Array.from({ length: 12 }, file));
  mine.add("f", Array.from({ length: 8 }, file));
  await soon(100);
  expect([most, mine.get().sending]).toEqual([2, []]);
  const inOrder = (count: number) => Array.from({ length: count }, (_, i) => `add ${i + 1}`);
  expect(calls).toEqual([...inOrder(12), ...inOrder(8)]);
});

test("after a dropped connection they go on by themselves, still two at a time, though nothing says it is back", async () => {
  fates = ["ok", ...Array(4).fill("unreachable")];
  const mine = album("ada", 100);
  mine.add("e", Array.from({ length: 10 }, file));
  await soon(50);
  expect(mine.get().sending.length).toBe(9);
  await soon(700);
  expect([most, mine.get().sending, idsOf(mine, "e").length]).toEqual([2, [], 10]);
});

test("while the connection is down one photo at a time looks whether it is back, and the first to arrive brings the rest", async () => {
  fates = ["unreachable", "unreachable", "unreachable", "unreachable"];
  const mine = album("ada", 100);
  mine.add("e", Array.from({ length: 10 }, file));
  await soon(180);
  // The other eight are not tried while nothing gets through.
  expect(calls).toEqual(["add 1", "add 2", "add 1"]);
  expect([mine.get().sending.length, mine.get().going]).toEqual([10, "waiting"]);
  await soon(1000);
  expect(calls.length).toBe(14);
  expect(mine.get().sending).toEqual([]);
});

test("one that is due while two others are on their way waits for a place, and nothing runs until there is one", async () => {
  fates = ["unreachable", "ok", "hangs", "hangs"];
  const mine = album("ada", 100);
  mine.add("e", Array.from({ length: 4 }, file));
  // Time cannot pass while a timer calls itself without end.
  await soon(500);
  expect(mine.get().sending.map(({ turn }) => turn)).toEqual(["missed", "going", "going"]);
  mine.drop(mine.get().sending[1].key);
  await soon();
  expect(calls.filter((call) => call.startsWith("add"))).toEqual(["add 1", "add 2", "add 3", "add 4", "add 1"]);
  expect(idsOf(mine, "e")).toEqual(["p1", "p2"]);
});

test("leaving out the one that goes ahead does not strand the rest", async () => {
  fates = ["unreachable", "unreachable", "hangs"];
  const mine = album("ada", 10);
  mine.add("e", [file(), file()]);
  await soon(18);
  mine.drop(mine.get().sending.find(({ turn }) => turn === "going")!.key);
  mine.retry(mine.get().sending[0].key);
  await soon(20);
  expect([mine.get().sending, idsOf(mine, "e").length]).toEqual([[], 1]);
});

test("one that waits for its turn can be left out, and one that is left out makes room", async () => {
  fates = ["hangs", "hangs"];
  const mine = album();
  mine.add("e", [file(), file(), file(), file()]);
  await soon();
  mine.drop(mine.get().sending[2].key);
  mine.stop();
  await soon();
  expect(calls.filter((call) => call.startsWith("add"))).toEqual(["add 1", "add 2"]);
});

test("a lost place starts over, and drops what does not come back", async () => {
  there = [photo("a", "e", 1, 9), photo("b", "e", 2, 9)];
  const mine = album("ada", 5);
  await mine.refresh();
  // Restored from an earlier day, so with lower versions.
  there = [photo("b", "e", 2, 3)];
  refusals = ["bad_since"];
  await mine.refresh();
  // One that arrives meanwhile neither hides the others nor is lost.
  mine.add("f", [file()]);
  await soon(3);
  expect([idsOf(mine, "e"), idsOf(mine, "f")]).toEqual([["a", "b"], ["p1"]]);
  await soon(20);
  expect(mine.get().photos.get("e")).toEqual(there);
  expect(idsOf(mine, "f")).toEqual(["p1"]);
  there = [];
  refusals = ["bad_since"];
  await mine.refresh();
  await soon(20);
  expect(mine.get().photos.size).toBe(0);
});

test("small copies on the screen are never let go, and the rest are past a limit, sent from here or not", async () => {
  there = Array.from({ length: 170 }, (_, i) => photo(`a${i}`, "e", i));
  const mine = album();
  await mine.refresh();
  const leaves = mine.show("a0");
  const [first, second] = [await mine.small("a0"), await mine.small("a1")];
  for (let i = 2; i < 170; i++) await mine.small(`a${i}`);
  expect(await (await fetch(first)).text()).toBe("a0");
  expect(fetch(second)).rejects.toThrow();
  leaves();
  mine.add("f", Array.from({ length: 150 }, file));
  await soon(400);
  expect(fetch(first)).rejects.toThrow();
});

test("a full-size photo is loaded once however often it is opened, and is gone with the person", async () => {
  there = [photo("a", "e", 1), { ...photo("b", "e", 2), bytes: 90_000_000 }, { ...photo("c", "e", 3), bytes: 90_000_000 }];
  const mine = album();
  await mine.refresh();
  const [first, again] = await Promise.all([mine.full("a"), mine.full("a")]);
  expect(await mine.full("a")).toBe(first!);
  expect([again, loads]).toEqual([first, 1]);
  await mine.full("b");
  expect(await mine.full("a")).toBe(first!);
  // Too much to hold, so the ones opened longest ago go.
  await mine.full("c");
  await mine.full("b");
  expect(loads).toBe(4);
  const last = await mine.full("a");
  mine.stop();
  await soon();
  expect(fetch(last!)).rejects.toThrow();
});

test("a full-size photo that is on the person's phone is never asked for", async () => {
  there = [{ ...photo("a", "e", 1), fullKept: false }];
  const mine = album();
  await mine.refresh();
  expect(await mine.full("a")).toBeNull();
  expect(loads).toBe(0);
  expect(await mine.small("a")).toStartWith("blob:");
});

test("a full-size photo they have gone on from is not waited for, and can be opened again", async () => {
  there = [photo("a", "e", 1)];
  const mine = album();
  await mine.refresh();
  const left = new AbortController();
  slow = true;
  const asked = mine.full("a", left.signal);
  await soon();
  left.abort();
  expect(await asked).toBeNull();
  slow = false;
  expect(await mine.full("a", new AbortController().signal)).toStartWith("blob:");
  expect(loads).toBe(2);
});

test("a photo left out while offline is never added when the connection is back", async () => {
  fates = ["unreachable"];
  const mine = album();
  mine.add("e", [file()]);
  await soon();
  offline = true;
  mine.drop(mine.get().sending[0].key);
  await soon();
  expect(mine.get().sending).toEqual([]);
  offline = false;
  await mine.refresh();
  await soon();
  expect([calls.filter((call) => !call.startsWith("changes") && call !== "drop"), mine.get().sending, idsOf(mine, "e")]).toEqual([["add 1", "give up", "give up"], [], []]);
});

test("a photo that is on the line is never deleted by leaving it out, when only the answer that said so was lost", async () => {
  usesIds = true;
  fates = ["unreachable"];
  const mine = album();
  const one = file();
  mine.add("e", [one]);
  await soon();
  offline = true;
  mine.drop(mine.get().sending[0].key);
  await soon();
  // Another page finished it, or this one did.
  there = [{ ...photo(await idOf(one, "e"), "e", 1), bytes: one.size }];
  offline = false;
  await mine.refresh();
  await soon();
  expect([idsOf(mine, "e").length, mine.get().sending, there.length]).toEqual([1, [], 1]);
});

test("one that keeps failing is not sent again for each of the others that arrives", async () => {
  fates = ["unreachable"];
  const mine = album();
  mine.add("e", Array.from({ length: 8 }, file));
  await soon(60);
  expect(calls.filter((call) => call.startsWith("add"))).toHaveLength(8);
  expect(mine.get().sending.length).toBe(1);
});

test("the next visit knows what a closed page cut off", async () => {
  fates = ["ok", "hangs", "hangs"];
  album().add("e", [file(), file(), file()]);
  await soon();
  closePages();
  const next = album();
  expect(next.get().lost).toMatchObject([{ entryId: "e", count: 2 }]);
  expect(album("grace").get().lost).toEqual([]);
  next.forgetLost(["e"]);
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
  expect(other.get().lost).toMatchObject([{ entryId: "e", count: 1 }]);
});

test("hearing about one entry leaves the others' news alone, and an erased one has none", () => {
  fates = ["hangs", "hangs", "hangs"];
  const first = album();
  for (const entry of ["e", "f", "g"]) first.add(entry, [file()]);
  closePages();
  const next = album();
  next.forgetLost(["e"]);
  next.entryGone("g");
  expect(next.get().lost).toMatchObject([{ entryId: "f", count: 1 }]);
  closePages();
  expect(album().get().lost).toMatchObject([{ entryId: "f", count: 1 }]);
});

test("a small copy is loaded once, links are asked for together, and one made here is not loaded", async () => {
  there = [photo("a", "e", 1), photo("b", "e", 2)];
  const mine = album();
  await mine.refresh();
  const [first, , again] = await Promise.all([mine.small("a"), mine.small("b"), mine.small("a")]);
  expect(first).toBe(again);
  expect([loads, calls]).toEqual([2, ["changes undefined", "links a,b"]]);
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
  mine.entryGone("e", true);
  expect([idsOf(mine, "e"), idsOf(mine, "f"), mine.get().sending, mine.get().lost]).toEqual([[], ["b"], [], []]);
});

test("photos waiting for an entry that was erased elsewhere are not added, and the person is told, also on the next visit", async () => {
  fates = ["hangs", "hangs"];
  const mine = album();
  // The last two have not been sent yet.
  mine.add("e", [file(), file(), file(), file()]);
  await soon();
  mine.entryGone("e");
  await soon();
  const told = [{ entryId: NO_ENTRY, count: 4 }];
  expect([mine.get().sending, mine.get().lost]).toMatchObject([[], told]);
  mine.entryGone("e");
  expect(mine.get().lost).toMatchObject(told);
  closePages();
  expect(album().get().lost).toMatchObject(told);
});

test("an entry is looked at when its last two photos are deleted at the same time", async () => {
  there = [photo("p1", "e", 1), photo("p2", "e", 2)];
  const mine = album();
  await mine.refresh();
  const both = [mine.remove("p1"), mine.remove("p2")];
  expect(calls).not.toContain("drop");
  there = [];
  await Promise.all(both);
  await soon();
  expect(calls.filter((call) => call === "drop")).toHaveLength(1);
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

test("a photo refused because something was deleted has someone find out what", async () => {
  fates = ["photo_unreadable", "deleted"];
  const mine = album();
  mine.add("e", [file(), file()]);
  await soon(20);
  // Until then it stays, since only the photo itself may be gone.
  expect([refused, mine.get().sending.length]).toEqual([1, 2]);
});

test("photos picked together learn what their files say together, and each keeps its key once it is there", async () => {
  fates = ["hangs", "ok", "ok"];
  const mine = album();
  const known: number[] = [];
  mine.subscribe(() => known.push(mine.get().sending.filter(({ facts }) => facts).length));
  mine.add("e", [file(), file(), file()]);
  const keys = mine.get().sending.map(({ key }) => key);
  await soon(0);
  expect(known.find((count) => count > 0)).toBe(3);
  await soon();
  expect([...mine.get().arrived]).toEqual([["p2", keys[1]], ["p3", keys[2]]]);
  expect(mine.get().isRead).toBe(false);
  await mine.refresh();
  expect(mine.get().isRead).toBe(true);
});

test("a photo that is read from the server before its own answer comes keeps its key, so it is not there twice", async () => {
  fates = ["hangs"];
  const mine = album();
  const one = file();
  mine.add("e", [one]);
  const [{ key }] = mine.get().sending;
  await soon();
  const id = await idOf(one, "e");
  there = [photo(id, "e", 1)];
  await mine.refresh();
  expect(mine.get().sending).toHaveLength(1);
  expect([...mine.get().arrived]).toEqual([[id, key]]);
});

// --- photos by themselves ---

const alone = (...files: Blob[]) => files.map((file) => ({ file, timing: moment }));

test("a photo by itself gets an entry of its own, made right before it is sent", async () => {
  const mine = album();
  const placed = await mine.addBare(alone(file(), file(), file()));
  expect([...mine.get().bare]).toEqual(placed.map(({ id }) => [id, moment]));
  await soon(20);
  expect(calls.filter((call) => call === "make")).toHaveLength(3);
  expect(calls.slice(0, 3)).not.toEqual(["make", "make", "make"]);
  expect([...bare].sort()).toEqual(placed.map(({ id }) => id).sort());
  for (const { id } of placed) expect(mine.get().photos.get(id)).toHaveLength(1);
  expect([mine.get().sending, mine.get().bare.size, items.size]).toEqual([[], 0, 0]);
});

test("one that cannot be read never gets an entry", async () => {
  const mine = album();
  await mine.addBare(alone(new Blob([])));
  await soon(20);
  // It leaves the line, and the corner says so until it has been read.
  expect(mine.get()).toMatchObject({ sending: [], cannot: ["photo_unreadable"] });
  expect(calls).toEqual([]);
  expect(items.size).toBe(1);
  mine.forgetCannot();
  expect(items.size).toBe(0);
});

test("a lost connection before its entry was made is tried again by itself, and the rest follow", async () => {
  offline = true;
  const mine = album("ada", 10);
  await mine.addBare(alone(file(), file(), file()));
  await soon(5);
  expect(mine.get().going).toBe("waiting");
  offline = false;
  await soon(60);
  expect(mine.get().sending).toEqual([]);
  expect(bare.size).toBe(3);
});

test("leaving it out takes its entry too, also once the connection is back", async () => {
  fates = ["unreachable"];
  const mine = album("ada", 10);
  await mine.addBare(alone(file()));
  await soon(3);
  expect(bare.size).toBe(1);
  offline = true;
  mine.drop(mine.get().sending[0].key);
  expect(mine.get().bare.size).toBe(0);
  offline = false;
  await soon(40);
  expect([bare.size, calls.includes("drop")]).toEqual([0, true]);
});

test("a page that closes leaves no entry without its photo, and the next one says how many never came", async () => {
  fates = ["hangs", "hangs"];
  const placed = await album().addBare(alone(file(), file(), file()));
  await soon(5);
  expect(bare.size).toBe(2);
  // The first arrived after all, with only the answer lost, and the second was given a name meanwhile.
  there = [photo("p1", placed[0].id, 1)];
  named.add(placed[1].id);
  closePages();
  const next = album();
  await next.refresh();
  await soon();
  expect(next.get().lost).toEqual([]);
  next.entriesRead();
  await soon();
  expect(next.get().lost).toMatchObject([{ entryId: placed[1].id, count: 1 }, { entryId: NO_ENTRY, count: 1 }]);
  next.forgetLost([NO_ENTRY]);
  expect(next.get().lost).toHaveLength(1);
});

test("what another page leaves behind is looked at anew, since its photo may have landed at the last moment", async () => {
  fates = ["hangs"];
  const [placed] = await album().addBare(alone(file()));
  await soon();
  const other = album();
  other.entriesRead();
  await other.refresh();
  closePages();
  await soon();
  expect([refused, other.get().lost]).toEqual([1, []]);
  there = [photo("p1", placed.id, 1)];
  other.takeIn(there[0]);
  other.entriesRead();
  await other.refresh();
  await soon();
  expect([bare.size, other.get().lost]).toEqual([1, []]);
});

test("what a page left behind is settled too when that is noticed in the middle of the first read", async () => {
  fates = ["hangs"];
  await album().addBare(alone(file()));
  await soon();
  const next = album();
  next.entriesRead();
  const reading = next.refresh();
  closePages();
  next.entriesRead();
  await reading;
  await soon();
  expect([bare.size, next.get().lost]).toMatchObject([0, [{ entryId: NO_ENTRY, count: 1 }]]);
});

test("an entry is looked at once its last photo is deleted, and never while another is on its way", async () => {
  there = [photo("p1", "e", 1), photo("p2", "f", 1), photo("p3", "f", 2)];
  const mine = album();
  await mine.refresh();
  await mine.remove("p2");
  await soon();
  expect(calls).not.toContain("drop");
  // A new one waits in the place of the old one.
  fates = ["unreachable"];
  mine.add("e", [file()]);
  await soon();
  await mine.remove("p1");
  await soon();
  expect([calls.includes("drop"), mine.get().sending.length, mine.get().awaited.has("e")]).toEqual([false, 1, true]);
  mine.drop(mine.get().sending[0].key);
  await soon();
  expect(calls.filter((call) => call === "drop")).toHaveLength(1);
});

test("an entry somebody writes on, or typed something for, stays when its photo is left out", async () => {
  fates = ["unreachable", "unreachable"];
  const mine = album();
  const [one, two] = await mine.addBare(alone(file(), file()));
  await soon();
  const done = mine.write(one.id);
  drafts.add(two.id);
  for (const { key } of mine.get().sending) mine.drop(key);
  await soon(20);
  expect([bare.size, calls.includes("drop")]).toEqual([2, false]);
  done();
  await soon();
  expect([...bare]).toEqual([two.id]);
  // Also when this page closes, and until the words are saved or thrown away.
  closePages();
  const next = album();
  await next.refresh();
  next.entriesRead();
  await soon();
  expect([bare.size, next.get().lost]).toEqual([1, []]);
  drafts.clear();
  await next.refresh();
  await soon();
  expect(bare.size).toBe(0);
});

test("the next page says what never came, also when words typed for it keep its entry", async () => {
  fates = ["hangs"];
  const [placed] = await album().addBare(alone(file()));
  await soon();
  drafts.add(placed.id);
  closePages();
  const next = album();
  await next.refresh();
  next.entriesRead();
  await soon();
  expect([bare.size, next.get().lost]).toMatchObject([1, [{ entryId: placed.id, count: 1 }]]);
});

test("an entry whose photo a closed page was sending is looked at once a visit, until the server gives that photo up", async () => {
  fates = ["hangs"];
  const [placed] = await album().addBare(alone(file()));
  await soon();
  awaited.add(placed.id);
  const visit = async () => {
    closePages();
    calls = [];
    const next = album();
    await next.refresh();
    next.entriesRead();
    await next.refresh();
    await soon();
    return [bare.size, calls.filter((call) => call === "drop").length, next.get().lost];
  };
  const [told, nowhere] = [placed.id, NO_ENTRY].map((entryId) => [{ entryId, count: 1 }]);
  expect(await visit()).toMatchObject([1, 1, told]);
  expect(await visit()).toMatchObject([1, 1, told]);
  awaited.clear();
  expect(await visit()).toMatchObject([0, 1, nowhere]);
  expect(await visit()).toMatchObject([0, 0, nowhere]);
});

test("an entry whose photo came after all is not looked at again", async () => {
  fates = ["hangs"];
  const [placed] = await album().addBare(alone(file()));
  await soon();
  closePages();
  there = [photo("p1", placed.id, 1)];
  const next = album();
  await next.refresh();
  next.entriesRead();
  await soon();
  closePages();
  calls = [];
  const last = album();
  await last.refresh();
  last.entriesRead();
  await soon();
  expect([bare.size, calls.includes("drop"), last.get().lost]).toEqual([1, false, []]);
});

test("an entry that lost its words while its only photo was on its way is looked at too", async () => {
  fates = ["hangs"];
  album().add("e", [file()]);
  await soon();
  closePages();
  const next = album();
  await next.refresh();
  next.entriesRead();
  await soon();
  expect([calls.includes("drop"), next.get().lost]).toMatchObject([true, [{ entryId: NO_ENTRY, count: 1 }]]);
});

test("one can wait until the server knows of a photo, or that none got there", async () => {
  known = true;
  fates = ["hangs"];
  const mine = album();
  mine.add("e", [file()]);
  expect(await mine.hasOne("e")).toBe(true);
  fates = ["unreachable"];
  known = false;
  mine.add("f", [file()]);
  expect(await mine.hasOne("f")).toBe(false);
  // Others that are stuck do not hold it up, and the rest of its own wait for their turn.
  fates = ["hangs", "hangs", "hangs"];
  known = true;
  const stuck = album();
  stuck.add("g", [file(), file(), file()]);
  stuck.add("h", [file(), file()]);
  await soon();
  calls = [];
  expect(await stuck.hasOne("h")).toBe(true);
  expect(calls).toEqual(["add 1"]);
});

// --- hundreds at once ---

const many = (count: number) => alone(...Array.from({ length: count }, file));

const tries = () => calls.filter((call) => call.startsWith("add")).length;

test("when storage keeps saying no it stops, says so, and goes on only when asked", async () => {
  fates = Array(50).fill("not_stored");
  const mine = album("ada", 10);
  await mine.addBare(many(20));
  await soon(200);
  // Two at once, and one more after each of two waits.
  const sent = tries();
  expect(sent).toBe(4);
  expect([mine.get().going, mine.get().no, mine.get().about.length]).toEqual(["refused", "not_stored", 20]);
  // Coming back to the page asks once more, with one photo.
  await mine.refresh();
  await soon(50);
  expect(tries()).toBe(sent + 1);
  fates = [];
  mine.goOn();
  await soon(60);
  expect([mine.get().going, mine.get().sending, mine.get().photos.size]).toEqual(["on", [], 20]);
});

test("a moment of trouble stops nothing", async () => {
  fates = Array(2).fill("unavailable");
  const mine = album("ada", 30);
  await mine.addBare(many(60));
  await soon(15);
  expect([mine.get().going, tries()]).toEqual(["waiting", 2]);
  await soon(200);
  expect([mine.get().sending, mine.get().photos.size]).toEqual([[], 60]);
});

test("once there is room again, coming back is enough", async () => {
  fates = Array(4).fill("unavailable");
  const mine = album("ada", 10);
  await mine.addBare(many(6));
  await soon(80);
  expect([mine.get().going, mine.get().no]).toEqual(["refused", "unavailable"]);
  await mine.refresh();
  await soon(60);
  expect(mine.get().sending).toEqual([]);
});

test("stopping sends nothing more, whatever comes, and going on finishes", async () => {
  slowly = true;
  const mine = album("ada", 10);
  await mine.addBare(many(8));
  await soon(12);
  mine.stopSending();
  await soon(20);
  const [sent, left] = [tries(), mine.get().sending.length];
  expect([mine.get().going, left > 0]).toEqual(["stopped", true]);
  await mine.refresh();
  await soon(30);
  expect([tries(), mine.get().sending.length]).toEqual([sent, left]);
  mine.goOn();
  await soon(120);
  expect([mine.get().sending, mine.get().photos.size]).toEqual([[], 8]);
});

test("one added after stopping goes up, and then those that were stopped are told", async () => {
  slowly = true;
  const mine = album("ada", 10);
  await mine.addBare(many(8));
  mine.stopSending();
  await mine.addBare(many(1));
  expect([mine.get().going, mine.get().about.length]).toEqual(["on", 1]);
  await soon(40);
  expect([mine.get().going, mine.get().about.length, mine.get().photos.size]).toEqual(["stopped", 8, 1]);
});

test("nothing that was stopped, refused or waiting outlives its photos", async () => {
  for (const end of ["stopped", "refused", "waiting"] as const) {
    fates = end === "stopped" ? ["hangs", "hangs"] : Array(4).fill(end === "refused" ? "not_stored" : "unreachable");
    const mine = album("ada", 10);
    await mine.addBare(many(3));
    if (end === "stopped") mine.stopSending();
    await soon(end === "refused" ? 80 : 5);
    expect(mine.get().going).toBe(end);
    for (const { key } of mine.get().sending) mine.drop(key);
    fates = [];
    await mine.addBare(many(1));
    await soon(5);
    expect([mine.get().sending, mine.get().photos.size]).toEqual([[], 1]);
  }
});

test("when the ones that failed are dropped, the rest go up at once", async () => {
  fates = ["unreachable", "unreachable"];
  const mine = album();
  mine.add("e", Array.from({ length: 5 }, file));
  await soon();
  for (const { key, turn } of mine.get().sending) if (turn === "missed") mine.drop(key);
  await soon(20);
  expect([mine.get().sending, idsOf(mine, "e").length]).toEqual([[], 3]);
});

test("a file the phone has let go of is told, and holds up nothing", async () => {
  const gone = file();
  lostFiles.add(gone);
  const mine = album();
  await mine.addBare(alone(file(), gone, file()));
  await soon(20);
  expect([mine.get().sending, mine.get().cannot, mine.get().photos.size]).toEqual([[], ["photo_unreadable"], 2]);
  expect(await mine.alreadyThere([gone])).toEqual(new Set());
  // One for an entry says so in its place, and can be left out.
  mine.add("e", [gone]);
  await soon(20);
  expect(mine.get().sending.map(({ turn, problem }) => [turn, problem])).toEqual([["failed", "That photo could not be read."]]);
  expect(await mine.hasOne("e")).toBe(false);
});

test("waiting for a photo of an entry ends also when sending was stopped, or the connection is gone", async () => {
  known = true;
  fates = ["hangs", "hangs"];
  const mine = album();
  mine.add("e", [file(), file(), file()]);
  await soon();
  mine.stopSending();
  known = false;
  // Those that were stopped are asked for now, and so is one that is new.
  mine.add("f", [file()]);
  expect(await mine.hasOne("f")).toBe(true);
  fates = Array(9).fill("unreachable");
  mine.add("g", Array.from({ length: 5 }, file));
  expect(await mine.hasOne("g")).toBe(false);
});

test("picking again what failed, was stopped or was refused sends that one, and only once", async () => {
  usesIds = true;
  fates = ["invalid", "hangs"] as never;
  const mine = album();
  const [bad, held] = many(2);
  await mine.addBare([bad, held]);
  await soon();
  mine.stopSending();
  expect(mine.get().sending.map(({ turn }) => turn)).toEqual(["failed", "stopped"]);
  expect((await mine.alreadyThere([bad.file, held.file])).size).toBe(0);
  await mine.addBare([bad, held]);
  expect(mine.get().sending).toHaveLength(2);
  await soon(20);
  expect([mine.get().sending, there.length]).toEqual([[], 2]);
});

test("the same photo twice for one entry is one, and dropping either strands nothing", async () => {
  usesIds = slowly = true;
  const mine = album();
  const one = file();
  mine.add("e", [one, new Blob([one])]);
  await soon(3);
  expect(mine.get().sending).toHaveLength(1);
  mine.drop(mine.get().sending[0].key);
  await soon(20);
  expect(mine.get().sending).toEqual([]);
});

test("leaving the rest out asks the server only about those it may know", async () => {
  slowly = true;
  const mine = album("ada", 10);
  await mine.addBare(many(100));
  await soon(12);
  mine.stopSending();
  await soon(20);
  const arrived = mine.get().photos.size;
  mine.leaveOut();
  await soon(20);
  expect([mine.get().sending, mine.get().going, mine.get().photos.size]).toEqual([[], "on", arrived]);
  expect(calls.filter((call) => /drop|give up/.test(call)).length).toBeLessThanOrEqual(4);
  expect(items.size).toBe(0);
});

test("a page that closes among hundreds leaves two entries to look at, and one number to tell", async () => {
  fates = ["ok", "ok", "ok", "hangs", "hangs"];
  const placed = await album().addBare(many(300));
  await soon(20);
  there = placed.slice(0, 3).map(({ id }, i) => photo(`p${i}`, id, 1));
  const kept = [...items.values()].join().length;
  // A few letters for each, by which it is known when it is picked again.
  expect(kept).toBeLessThan(300 * 12);
  closePages();
  calls = [];
  const next = album();
  await next.refresh();
  next.entriesRead();
  await soon(10);
  expect(next.get().lost).toMatchObject([{ entryId: NO_ENTRY, count: 297 }]);
  expect(calls.filter((call) => call === "drop")).toHaveLength(2);
});

test("the same photos picked again go on where they were cut off, under the same IDs", async () => {
  usesIds = true;
  fates = ["ok", "hangs", "hangs"];
  const picked = many(3);
  const [first] = [await album().addBare(picked)];
  await soon(10);
  closePages();
  // The first is there. The server waits for the photos of the other two.
  awaited = new Set(first.slice(1).map(({ id }) => id));
  there = [{ ...photo(`photo---------8 ${await picked[0].file.text()} ${first[0].id} 0`, first[0].id, 1), bytes: picked[0].file.size }];
  const next = album();
  await next.refresh();
  const known = await next.alreadyThere(picked.map((one) => one.file));
  expect([...known]).toEqual([picked[0].file]);
  expect((await next.addBare(picked.slice(1))).map(({ id }) => id)).toEqual(first.slice(1).map(({ id }) => id));
  await soon(10);
  expect([next.get().sending, next.get().photos.size]).toEqual([[], 3]);
});

test("a photo picked twice, or on its way already, is the same one", async () => {
  slowly = true;
  const mine = album();
  const [one, two] = [file(), file()];
  await mine.addBare(alone(one));
  const [again, twice] = [new Blob([one]), new Blob([two])];
  const there = await mine.alreadyThere([again, two, twice]);
  expect([there.has(again), there.has(two), there.has(twice)]).toEqual([true, false, true]);
});

test("how many there are is written down before anything else happens, and their marks right after", async () => {
  const picked = many(40);
  const closing = album();
  const placing = closing.addBare([...picked, ...alone(new Blob([]))]);
  // Not one step of it has been waited for.
  expect(JSON.parse([...items.values()].join())).toMatchObject([{ entryId: NO_ENTRY, count: 41, bare: true }]);
  closePages();
  const next = album();
  next.entriesRead();
  await next.refresh();
  await soon();
  expect(next.get().lost).toMatchObject([{ entryId: NO_ENTRY, count: 41 }]);
  closing.stop();
  await placing;
});

test("picked again, they are no longer told as missing, each by itself, and those still missing are", async () => {
  fates = Array(9).fill("unreachable");
  const picked = many(5);
  await album().addBare(picked);
  await soon();
  closePages();
  fates = [];
  const next = album();
  next.entriesRead();
  await next.refresh();
  await soon(20);
  const lost = () => next.get().lost.reduce((sum, { count }) => sum + count, 0);
  expect(lost()).toBe(5);
  // Looked at in the screen for adding, twice, and not put up.
  await next.alreadyThere([picked[0].file, new Blob([picked[0].file])]);
  // One that was never among them.
  await next.addBare(many(1));
  expect(lost()).toBe(5);
  await next.addBare(picked.slice(0, 3));
  expect(lost()).toBe(2);
  // The same ones once more change nothing.
  await soon(20);
  await next.addBare(picked.slice(0, 3));
  expect(lost()).toBe(2);
  await next.addBare(picked.slice(3));
  expect(lost()).toBe(0);
  await soon(20);
  expect(new Set(settled)).toEqual(new Set(await Promise.all([...picked, { file: new Blob(["x5"]) }].map(({ file }) => file.text()))));
  expect(items.size).toBe(0);
});

test("cut off again in the middle, each is told once", async () => {
  fates = ["hangs", "hangs"];
  const picked = many(6);
  await album().addBare(picked);
  await soon();
  closePages();
  fates = ["hangs", "hangs"];
  const next = album();
  next.entriesRead();
  await next.refresh();
  await soon(20);
  await next.addBare(picked);
  await soon();
  closePages();
  const last = album();
  last.entriesRead();
  await last.refresh();
  await soon(20);
  expect(last.get().lost.reduce((sum, { count }) => sum + count, 0)).toBe(6);
});

test("what an entry with words lacks is settled on that entry, and not by a photo that stands by itself", async () => {
  bare.add("e");
  named.add("e");
  fates = ["hangs"];
  const one = file();
  album().add("e", [one]);
  await soon();
  closePages();
  fates = [];
  const next = album();
  next.entriesRead();
  await next.refresh();
  await soon();
  expect(next.get().lost).toMatchObject([{ entryId: "e", count: 1 }]);
  await next.addBare(alone(one));
  await soon();
  expect(next.get().lost).toHaveLength(1);
  next.add("e", [one]);
  await soon();
  expect(next.get().lost).toEqual([]);
});

test("one that has been deleted can come back, under another ID", async () => {
  const mine = album();
  const [one] = many(1);
  const [{ id }] = await mine.addBare([one]);
  await soon(10);
  // Known here.
  erased.add(id);
  mine.entryGone(id, true);
  const [back] = await mine.addBare([one]);
  expect(back.id).not.toBe(id);
  await soon(10);
  expect([...mine.get().photos.keys()]).toEqual([back.id]);
  // And not known here: only the server can say.
  const other = album();
  forgetful = true;
  await other.addBare([one]);
  await soon(10);
  expect(other.get().sending).toEqual([]);
  // It went to the one that is there already.
  expect(bare.size).toBe(2);
});

test("what is told of progress does not make the photos on the line look new", async () => {
  known = true;
  fates = ["hangs"];
  const mine = album();
  await mine.addBare(many(2));
  await soon(10);
  const { sending } = mine.get();
  await soon(300);
  expect(mine.get().progress.size).toBeGreaterThan(0);
  expect(mine.get().sending).toBe(sending);
});
