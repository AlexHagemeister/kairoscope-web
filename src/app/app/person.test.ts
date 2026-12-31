import { expect, test } from "bun:test";
import type { Entry } from "@/core/entry";
import type { Answer } from "../api-client";
import type { Changes } from "../entries-client";
import { bareEntriesOf, createPerson, type Mine, type Who } from "./person";

const entry = (id: string, version = 1): Entry =>
  ({ id, version, name: id, timing: { start: "unknown", end: "ongoing" }, changedAt: "2026-01-01T00:00:00.000Z" });
const page = (entries: Entry[], next = "1", deleted: string[] = []): Answer<Changes> =>
  ({ ok: true, entries, deleted: deleted.map((id) => ({ id, deletedAt: "" })), next });
const failure = (error: string): Answer<Changes> => ({ ok: false, error, message: error });
const soon = (ms = 1) => new Promise((resolve) => setTimeout(resolve, ms));

const mine = { album: { refresh: async () => {}, entryGone() {}, entriesRead() {}, stop() {} } } as unknown as Mine;

/** Answers in the order they are asked for. The last one repeats. */
function setUp(whos: Who[], answers: (Answer<Changes> | Promise<Answer<Changes>>)[], tryAgainMs = [5]) {
  const told: (string | null)[] = [];
  const asked: [string, string | undefined][] = [];
  const person = createPerson({
    ask: async () => (whos.length > 1 ? whos.shift()! : whos[0]),
    clientFor: (userId) => ({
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

test("a line is known to be empty only once it was read, and nobody's email outlives them", async () => {
  const whos: Who[] = [{ where: "in", userId: "ana", email: "ana@example.com" }];
  const { person } = setUp(whos, [failure("unreachable"), page([])], [60_000]);
  await person.refresh();
  expect([person.get().email, person.get().isRead]).toEqual(["ana@example.com", false]);
  await person.refresh();
  expect([person.get().isRead, person.get().entries.size]).toEqual([true, 0]);
  whos[0] = { where: "out" };
  await person.refresh();
  expect([person.get().email, person.get().isRead]).toEqual([null, false]);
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

test("whether an entry is empty is asked of the server, and what it says is taken in", async () => {
  const [empty, named] = [{ ...entry("a"), name: "" }, entry("a")];
  const answers = [
    { ok: true, deleted: { id: "a", deletedAt: "" } }, { ok: true, deleted: null, entry: empty },
    { ok: true, deleted: null, entry: named }, { ok: false, error: "unreachable", message: "" },
  ] as const;
  const asked: string[] = [];
  const news: object[] = [];
  let next = 0;
  const bare = bareEntriesOf({
    placeBare: async () => ({ ok: true, entry: empty }),
    hasUnsaved: () => false,
    removeIfEmpty: async (id) => (asked.push(id), answers[next++]),
  }, (some) => news.push(some), () => ({ items: new Map([["empty", empty], ["named", named]]), gone: new Set(["gone"]) }));
  const became = [];
  for (let i = 0; i < answers.length; i++) became.push(await bare.drop("a"));
  expect(became).toEqual(["gone", "photo", "kept", "unreachable"]);
  expect(["empty", "named", "gone", "new"].map(bare.stateOf)).toEqual(["bare", "says", "gone", "free"]);
  expect([asked.length, news]).toEqual([4, [{ entry: undefined, deleted: { id: "a", deletedAt: "" } }, { entry: empty, deleted: undefined }, { entry: named, deleted: undefined }]]);
});
