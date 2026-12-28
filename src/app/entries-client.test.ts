import { beforeEach, describe, expect, test } from "bun:test";
import type { EntryContent } from "@/core/entry";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { handleChanges, handleDelete, handleSave } from "@/server/entries/handler";
import { createEntriesClient } from "./entries-client";

const ID = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11";
const rain: EntryContent = {
  name: "Rain",
  timing: { start: { v: 1, from: { year: 2009 }, about: true }, end: null },
  words: "Everything smelled of it.",
};
const named = (name: string) => ({ ...rain, name });

class FakeStorage {
  items = new Map<string, string>();
  full = false;
  get length() {
    return this.items.size;
  }
  key = (index: number) => [...this.items.keys()][index] ?? null;
  getItem = (key: string) => this.items.get(key) ?? null;
  removeItem = (key: string) => void this.items.delete(key);
  setItem = (key: string, value: string) => {
    if (this.full) throw new Error("QuotaExceededError");
    this.items.set(key, value);
  };
}

let db: Db;
let storage: FakeStorage;
/** What happens to each request in turn: it arrives, it never does, only its answer is lost, or it comes late. */
let network: ("ok" | "lost" | "answer lost" | "late" | Response)[];
/** Lets the "late" request arrive, long after the phone gave up on it. */
let arrive: () => Promise<Response>;
/** Whose cookie the browser holds. */
let signedIn: string;
beforeEach(async () => {
  db = await emptyDatabase();
  await db.insert(users).values(["ada", "grace"].map((id) => ({ id, name: id, email: `${id}@example.com` })));
  storage = new FakeStorage();
  network = [];
  signedIn = "ada";
}, 60_000);

// The real server, with only the network between them made up.
async function send(path: string, init: RequestInit): Promise<Response> {
  const fate = network.shift() ?? "ok";
  if (fate instanceof Response) return fate;
  if (fate === "lost") throw new TypeError("Load failed");
  const request = new Request(`https://kairoscope.test${path}`, init);
  const backend = { who: async () => ({ id: signedIn }), db: () => db };
  const id = new URL(request.url).pathname.split("/")[4];
  const handle = () =>
    init.method === "GET" ? handleChanges(request, backend)
    : init.method === "PUT" ? handleSave(request, id, backend)
    : handleDelete(request, id, backend);
  if (fate === "late") {
    arrive = handle;
    throw new TypeError("Load failed");
  }
  const answer = await handle();
  if (fate === "answer lost") throw new TypeError("Load failed");
  return answer;
}
const client = (userId = "ada") => createEntriesClient({ userId, storage, fetch: send });
const must = <T extends { ok: boolean }>(answer: T) => {
  if (!answer.ok) throw new Error(JSON.stringify(answer));
  return answer as Extract<T, { ok: true }>;
};
const stored = async () => must(await client().changes()).entries;

test("saves, reads, edits, and deletes, and keeps nothing once it is saved", async () => {
  const { entry } = must(await client().save(ID, rain));
  const { entries, next } = must(await client().changes());
  expect(entries).toEqual([entry]);
  must(await client().save(ID, named("Hail"), entry));
  expect(must(await client().changes(next)).entries).toMatchObject([{ name: "Hail" }]);
  must(await client().remove(ID));
  expect(must(await client().changes(next))).toMatchObject({ entries: [], deleted: [{ id: ID }] });
  expect(storage.length).toBe(0);
});

describe("what the person typed is kept", () => {
  test("when nothing arrives, through a reload, until it is saved", async () => {
    network = ["lost"];
    expect(await client().save(ID, rain)).toMatchObject({ ok: false, error: "unreachable" });
    const [unsaved] = client().unsaved();
    expect(unsaved).toMatchObject({ id: ID, content: rain, base: null });
    must(await client().save(unsaved.id, unsaved.content, unsaved.base, unsaved));
    expect(client().unsaved()).toEqual([]);
  });

  test("when the entry is refused, on the phone or by the server", async () => {
    const future = { ...rain, timing: { ...rain.timing, start: { v: 1, from: { year: 9999 }, about: false } as const } };
    const open = client();
    expect(await open.save(ID, future)).toMatchObject({ ok: false, error: "date_in_future", message: "That has not happened yet." });
    expect(client().unsaved()).toMatchObject([{ content: future }]);
    network = [Response.json({ error: "signed_out", message: "You are signed out." }, { status: 401 })];
    expect(await open.save(ID, rain)).toMatchObject({ error: "signed_out", message: "You are signed out." });
    network = [new Response("<h1>Bad gateway</h1>", { status: 502 })];
    expect(await open.save(ID, rain)).toMatchObject({ error: "unavailable" });
    network = [new Response("<h1>A sign-in page</h1>")];
    expect(await open.save(ID, rain)).toMatchObject({ error: "unavailable" });
    network = [Response.json({ hello: 1 })];
    expect(await open.save(ID, rain)).toMatchObject({ error: "unavailable" });
    expect(client().unsaved()).toMatchObject([{ content: rain }]);
  });

  test("when the phone's storage is full", async () => {
    storage.full = true;
    network = ["lost"];
    const open = client();
    await open.save(ID, rain);
    expect(open.unsaved()).toMatchObject([{ content: rain }]);
    must(await open.save(ID, rain));
    expect(open.unsaved()).toEqual([]);
  });

  test("and is not offered to someone else on the same phone", async () => {
    network = ["lost"];
    await client().save(ID, rain);
    expect(client("grace").unsaved()).toEqual([]);
    client().unsaved().forEach(client().discard);
    expect(client().unsaved()).toEqual([]);
  });

  test("when the entry changed or was deleted on another device", async () => {
    const open = client();
    const { entry } = must(await open.save(ID, rain));
    const other = createEntriesClient({ userId: "ada", storage: new FakeStorage(), fetch: send });
    const { entry: theirs } = must(await other.save(ID, named("Hail"), entry));
    expect(await open.save(ID, named("Snow"), entry)).toMatchObject({ error: "changed_elsewhere", entry: theirs });
    expect(await stored()).toEqual([theirs]);
    // Their choice to keep their own.
    must(await open.save(ID, named("Snow"), theirs));
    await other.remove(ID);
    expect(await open.save(ID, named("Sleet"), theirs)).toMatchObject({ error: "deleted" });
    expect(client().unsaved()).toMatchObject([{ content: { name: "Sleet" } }]);
  });

  test("when another tab saves the same entry without it", async () => {
    const { entry } = must(await client().save(ID, rain));
    network = ["lost"];
    await client().save(ID, { ...rain, words: "Much more of it." }, entry);
    must(await client().save(ID, named("Hail"), entry));
    expect(client().unsaved()).toMatchObject([{ content: { words: "Much more of it." } }]);
  });
});

describe("a page left open while someone else signs in", () => {
  test("neither saves into their account nor reads it", async () => {
    const open = client();
    signedIn = "grace";
    expect(await open.save(ID, rain)).toMatchObject({ error: "another_person" });
    expect(await open.remove(ID)).toMatchObject({ error: "another_person" });
    expect(await open.changes()).toMatchObject({ error: "another_person" });
    expect(must(await client("grace").changes())).toMatchObject({ entries: [], deleted: [] });
    expect(client().unsaved()).toMatchObject([{ content: rain }]);
  });
});

describe("a save whose answer was lost", () => {
  test("does not look like someone else's change to the next one", async () => {
    network = ["answer lost", "answer lost"];
    const open = client();
    await open.save(ID, rain);
    await open.save(ID, named("Hail"));
    // The second was refused, since the first had arrived.
    expect(await stored()).toMatchObject([{ name: "Rain" }]);
    // After a reload, picking up where they were.
    const again = client();
    must(await again.save(ID, named("Snow"), null, again.unsaved()[0]));
    expect(await stored()).toMatchObject([{ name: "Snow" }]);
    expect(client().unsaved()).toEqual([]);
  });

  test("nor when the person discarded it", async () => {
    network = ["answer lost"];
    const open = client();
    await open.save(ID, rain);
    open.unsaved().forEach(open.discard);
    must(await open.save(ID, named("Snow")));
    expect(await stored()).toMatchObject([{ name: "Snow" }]);
  });

  test("cannot undo what the person took back, however late it arrives", async () => {
    const open = client();
    const { entry } = must(await open.save(ID, rain));
    network = ["late"];
    await open.save(ID, named("Hail"), entry);
    const { entry: back } = must(await open.save(ID, rain, entry));
    expect((await arrive()).status).toBe(409);
    expect(await stored()).toMatchObject([{ name: "Rain", changedAt: entry.changedAt }]);

    // The same, when the edit was itself sent on top of a save whose answer was lost.
    network = ["answer lost", "ok", "late"];
    await open.save(ID, named("Snow"), back);
    await open.save(ID, named("Hail"), back);
    must(await open.save(ID, named("Snow"), back));
    expect((await arrive()).status).toBe(409);
    expect(await stored()).toMatchObject([{ name: "Snow" }]);
  });

  test("still does not overwrite what someone else did after it", async () => {
    network = ["answer lost"];
    await client().save(ID, rain);
    const [entry] = await stored();
    const other = createEntriesClient({ userId: "ada", storage: new FakeStorage(), fetch: send });
    must(await other.save(ID, named("Hail"), entry));
    expect(await client().save(ID, named("Snow"))).toMatchObject({ error: "changed_elsewhere" });
    expect(await stored()).toMatchObject([{ name: "Hail" }]);
  });
});

test("saves made while one is on its way land in order", async () => {
  const open = client();
  const answers = await Promise.all([open.save(ID, rain), open.save(ID, named("Hail")), open.save(ID, named("Snow"))]);
  expect(answers.map((answer) => answer.ok)).toEqual([true, true, true]);
  expect(await stored()).toMatchObject([{ name: "Snow" }]);
  expect(open.unsaved()).toEqual([]);
});

test("typing something and taking it back leaves nothing old behind", async () => {
  const open = client();
  const answers = await Promise.all([open.save(ID, rain), open.save(ID, named("Hail")), open.save(ID, rain)]);
  expect(answers.map((answer) => answer.ok)).toEqual([true, true, true]);
  expect(await stored()).toMatchObject([{ name: "Rain" }]);
  expect(open.unsaved()).toEqual([]);
});

test("what is discarded while it waits is never sent, and what is typed after that is", async () => {
  const open = client();
  network = ["lost"];
  const first = open.save(ID, rain);
  const waiting = open.save(ID, named("Hail"));
  open.unsaved().forEach(open.discard);
  const after = open.save(ID, named("Snow"));
  expect(open.unsaved()).toMatchObject([{ content: { name: "Snow" } }]);
  expect(await first).toMatchObject({ error: "discarded" });
  expect(await waiting).toMatchObject({ error: "discarded" });
  // The one request that never arrives is Snow's, since the others were not sent.
  expect(await after).toMatchObject({ error: "unreachable" });
  expect(await stored()).toEqual([]);
  expect(open.unsaved()).toMatchObject([{ content: { name: "Snow" } }]);
});

test("a delete keeps what is typed after it", async () => {
  const { entry } = must(await client().save(ID, rain));
  const open = client();
  const removed = open.remove(ID);
  const typed = open.save(ID, named("Hail"), entry);
  expect((await removed).ok).toBe(true);
  expect(open.unsaved()).toMatchObject([{ content: { name: "Hail" } }]);
  expect(await typed).toMatchObject({ error: "deleted" });
  expect(open.unsaved()).toMatchObject([{ content: { name: "Hail" } }]);
});

test("a delete waits for the save before it", async () => {
  const open = client();
  const [saved, removed] = await Promise.all([open.save(ID, rain), open.remove(ID)]);
  expect([saved.ok, removed.ok]).toEqual([true, true]);
  expect(await stored()).toEqual([]);
  expect(open.unsaved()).toEqual([]);
});
