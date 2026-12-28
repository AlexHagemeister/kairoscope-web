import { describe, expect, test } from "bun:test";
import type { Entry } from "@/core/entry";
import type { Answer } from "../api-client";
import { createEntriesClient, type Changes, type Unsaved } from "../entries-client";
import { createPerson, type Mine, type Who } from "./person";

const entry = (id: string, version = 1): Entry =>
  ({ id, version, name: id, timing: { start: "unknown", end: "ongoing" }, changedAt: "2026-01-01T00:00:00.000Z" });
const page = (entries: Entry[], next = "1", deleted: string[] = []): Answer<Changes> =>
  ({ ok: true, entries, deleted: deleted.map((id) => ({ id, deletedAt: "" })), next });
const failure = (error: string): Answer<Changes> => ({ ok: false, error, message: error });
const soon = (ms = 1) => new Promise((resolve) => setTimeout(resolve, ms));

const mine = { album: { refresh: async () => true, has: () => false, entryGone() {}, stop() {} } } as unknown as Mine;

/** Answers in the order they are asked for. The last one repeats. */
function setUp(whos: Who[], answers: (Answer<Changes> | Promise<Answer<Changes>>)[], tryAgainMs = [5]) {
  const told: (string | null)[] = [];
  const asked: [string, string | undefined][] = [];
  const person = createPerson({
    ask: async () => (whos.length > 1 ? whos.shift()! : whos[0]),
    clientFor: (userId) => ({
      thrown: () => [],
      settleThrown: async () => ({ ok: true, deleted: [] }),
      changes: async (since) => {
        asked.push([userId, since]);
        return answers.length > 1 ? answers.shift()! : answers[0];
      },
    }),
    mineFor: () => mine,
    tryAgainMs,
    onKnown: (userId) => told.push(userId),
  });
  return { person, asked, told, names: () => [...person.get().entries.keys()].sort() };
}
const ana: Who = { where: "in", userId: "ana" };
const ben: Who = { where: "in", userId: "ben" };

test("signed out, nothing is read", async () => {
  const { person, asked } = setUp([{ where: "out" }], [page([])]);
  await person.refresh();
  expect(person.get().where).toBe("out");
  expect(asked).toEqual([]);
});

test("signed in, entries are read, and then only what is new", async () => {
  const { person, asked, names } = setUp([ana], [page([entry("a"), entry("b")], "7"), page([entry("c")], "8", ["a"])]);
  await person.refresh();
  expect(names()).toEqual(["a", "b"]);
  await person.refresh();
  expect(names()).toEqual(["b", "c"]);
  expect(asked).toEqual([["ana", undefined], ["ana", "7"]]);
});

test("a failed read says so, tries again, and takes it back", async () => {
  const { person, names } = setUp([ana], [failure("unreachable"), page([entry("a")])]);
  await person.refresh();
  expect(person.get()).toMatchObject({ where: "in", note: "Could not reach your entries. Trying again." });
  await soon(20);
  expect(names()).toEqual(["a"]);
  expect(person.get().note).toBeNull();
});

test("a later failure keeps what is there and says nothing", async () => {
  const { person, names } = setUp([ana, null], [page([entry("a")]), failure("unavailable")], [10_000]);
  await person.refresh();
  await person.refresh();
  expect(person.get()).toMatchObject({ where: "in", note: null });
  expect(names()).toEqual(["a"]);
  person.stop();
});

test("no answer about who is there reads as signed out, until one comes", async () => {
  const { person, names } = setUp([null, ana], [page([entry("a")])]);
  await person.refresh();
  // Which is not the same as being signed out.
  expect(person.get()).toMatchObject({ where: "out", unreached: true, note: "Could not reach Kairoscope. Trying again." });
  await soon(20);
  expect(names()).toEqual(["a"]);
  expect(person.get().note).toBeNull();
});

test("signing out empties it at once, and an answer on its way is not let in", async () => {
  let answer!: (value: Answer<Changes>) => void;
  const { person, names } = setUp([ana], [page([entry("a")]), new Promise((resolve) => (answer = resolve))]);
  await person.refresh();
  const reading = person.refresh();
  await soon();
  person.leave();
  expect(names()).toEqual([]);
  answer(page([entry("b")]));
  await reading;
  expect(names()).toEqual([]);
  expect(person.get()).toMatchObject({ where: "out", userId: null });
});

test("someone else signed in: the first one's entries are gone before the second one's come", async () => {
  const { person, asked, names } = setUp([ana, ben], [page([entry("a")]), page([entry("b")])]);
  await person.refresh();
  const seen: string[][] = [];
  person.subscribe(() => seen.push(names()));
  await person.refresh();
  expect(seen[0]).toEqual([]);
  expect(names()).toEqual(["b"]);
  expect(asked[1]).toEqual(["ben", undefined]);
});

test.each(["signed_out", "another_person"])("%s empties it", async (error) => {
  const { person, names } = setUp([ana, ana, { where: "out" }], [page([entry("a")]), failure(error)]);
  await person.refresh();
  await person.refresh();
  expect(names()).toEqual([]);
  expect(person.get()).toMatchObject({ where: "out", note: "You were signed out." });
  // Hearing it again does not take the words away.
  await person.refresh();
  expect(person.get().note).toBe("You were signed out.");
  person.stop();
});

test("signed out elsewhere says so, and signing out here does not", async () => {
  const { person } = setUp([ana, { where: "out" }], [page([entry("a")])]);
  await person.refresh();
  await person.refresh();
  expect(person.get().note).toBe("You were signed out.");
  const here = setUp([ana], [page([entry("a")])]).person;
  await here.refresh();
  here.leave();
  expect(here.get().note).toBeNull();
});

test("a page back from the browser's memory shows nothing until it knows who is there", async () => {
  const { person, names } = setUp([ana], [page([entry("a")])]);
  await person.refresh();
  const back = person.returned();
  expect(names()).toEqual([]);
  await back;
  expect(names()).toEqual(["a"]);
});

test("a lost place starts over, and drops what does not come back", async () => {
  const { person, names } = setUp([ana], [page([entry("a"), entry("b")]), failure("bad_since"), page([entry("b", 2)])]);
  await person.refresh();
  await person.refresh();
  await soon(20);
  expect(names()).toEqual(["b"]);
});

test("while a lost place is read again, a save and a deletion hide nothing else, and both last", async () => {
  const { person, names } = setUp([ana], [page([entry("a"), entry("b"), entry("c")]), failure("bad_since"), page([entry("b"), entry("c")])]);
  await person.refresh();
  await person.refresh();
  person.takeIn(mine, { entry: entry("d") });
  expect(names()).toEqual(["a", "b", "c", "d"]);
  person.takeIn(mine, { deleted: { id: "c", deletedAt: "" } });
  expect(names()).toEqual(["a", "b", "d"]);
  // The answer was on its way before either.
  await soon(20);
  expect(names()).toEqual(["b", "d"]);
});

test("the phone is told who is here, and that nobody is, but not that nobody could be asked", async () => {
  const { person, told } = setUp([ana, null, { where: "out" }], [page([])], [10_000]);
  await person.refresh();
  await person.refresh();
  expect(told).toEqual(["ana"]);
  await person.refresh();
  expect(told).toEqual(["ana", null]);
  const other = setUp([ana, null], [page([])], [10_000]);
  await other.person.refresh();
  other.person.leave();
  expect(other.told).toEqual(["ana", null]);
  other.person.stop();
  person.stop();
});

describe("something new that was thrown away, though its save had landed", () => {
  const draft = (id: string): Unsaved => {
    const { name, timing } = entry(id);
    return { id, content: { name, timing }, base: null, sent: [{ name, timing }], draft: "d", attempt: "t" };
  };
  /** One phone, whose storage outlives its pages, and a server that has "a" and "b" of Ana's. */
  function phone() {
    const items = new Map<string, string>();
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
      key: (i: number) => [...items.keys()][i] ?? null,
      get length() {
        return items.size;
      },
    };
    const server = { has: ["a", "b"], who: ana as Who, offline: false, refuses: false, noPhotos: false, asked: [] as string[], beforeDelete: undefined as string | undefined };
    const fetch = async (path: string, init: RequestInit) => {
      const userId = new Headers(init.headers).get("Kairoscope-User");
      server.asked.push(`${userId} ${init.method}`);
      if (init.method === "DELETE") server.beforeDelete = server.asked.at(-2);
      if (server.offline) throw new TypeError("Load failed");
      if (init.method === "GET") return Response.json({ entries: userId === "ana" ? server.has.map((id) => entry(id)) : [], deleted: [], next: "1", more: false });
      if (server.refuses) return Response.json({ error: "unavailable", message: "Later." }, { status: 503 });
      const id = path.split("/")[4];
      server.has = server.has.filter((other) => other !== id);
      return Response.json({ deleted: { id, deletedAt: "" } });
    };
    const open = (used: string[] = [], tryAgainMs = [5]) => {
      const person = createPerson({
        ask: async () => (server.offline ? null : server.who),
        clientFor: (userId) => createEntriesClient({ userId, storage, fetch }),
        mineFor: (_, entries) => ({ ...mine, entries, album: { ...mine.album, refresh: async () => (server.asked.push("photos"), !server.noPhotos), has: (id: string) => used.includes(id) } }) as unknown as Mine,
        tryAgainMs,
      });
      return { person, names: () => [...person.get().entries.keys()].sort() };
    };
    return { server, open, deletions: () => server.asked.filter((one) => one.endsWith("DELETE")) };
  }

  test("leaves the line at once, and the server", async () => {
    const { server, open } = phone();
    const { person, names } = open();
    await person.refresh();
    person.throwAway(person.get().mine!, draft("a"));
    expect(names()).toEqual(["b"]);
    await soon(20);
    expect([server.has, names()]).toEqual([["b"], ["b"]]);
    // Its photos first, so that what decides is as new as it can be.
    expect(server.beforeDelete).toBe("ana GET");
    person.stop();
  });

  test("goes once the connection is back, also when the app was closed, and is not shown until then", async () => {
    const { server, open } = phone();
    const first = open();
    await first.person.refresh();
    server.offline = true;
    first.person.throwAway(first.person.get().mine!, draft("a"));
    await soon(20);
    first.person.stop();
    expect(server.has).toEqual(["a", "b"]);

    server.offline = false;
    server.refuses = true;
    const { person, names } = open();
    const seen: string[][] = [];
    person.subscribe(() => seen.push(names()));
    await person.refresh();
    server.refuses = false;
    await soon(30);
    expect(server.has).toEqual(["b"]);
    expect(seen.flat()).not.toContain("a");
    person.stop();
  });

  test("is not touched while someone else is signed in", async () => {
    const { server, open, deletions } = phone();
    const { person } = open();
    await person.refresh();
    server.offline = true;
    person.throwAway(person.get().mine!, draft("a"));
    server.offline = false;
    server.who = ben;
    await soon(30);
    expect([person.get().userId, server.has, deletions()]).toEqual(["ben", ["a", "b"], []]);
    server.who = ana;
    await person.refresh();
    await soon(30);
    expect([server.has, deletions()]).toEqual([["b"], ["ana DELETE"]]);
    person.stop();
  });

  test("waits while its photos cannot be read, and stays when it has some", async () => {
    const { server, open, deletions } = phone();
    server.noPhotos = true;
    const used: string[] = [];
    const { person, names } = open(used);
    await person.refresh();
    person.throwAway(person.get().mine!, draft("a"));
    await soon(20);
    expect([deletions(), names()]).toEqual([[], ["b"]]);
    used.push("a");
    server.noPhotos = false;
    await soon(20);
    expect([deletions(), names()]).toEqual([[], ["a", "b"]]);
    person.stop();
  });

  test("the second of two does not wait long because the first had failed", async () => {
    const { server, open } = phone();
    const { person } = open([], [5, 5, 60_000]);
    await person.refresh();
    server.refuses = true;
    person.throwAway(person.get().mine!, draft("a"));
    person.throwAway(person.get().mine!, draft("b"));
    await soon(30);
    server.refuses = false;
    await person.refresh();
    expect(server.has).toEqual(["b"]);
    await soon(30);
    expect(server.has).toEqual([]);
    person.stop();
  });

  test("a change is only let go of", async () => {
    const { open, deletions } = phone();
    const { person, names } = open();
    await person.refresh();
    person.throwAway(person.get().mine!, { ...draft("a"), base: entry("a") });
    await soon(20);
    expect([deletions(), names()]).toEqual([[], ["a", "b"]]);
    person.stop();
  });
});
