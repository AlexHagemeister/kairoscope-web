import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { isNewDraft, type Entry, type EntryContent } from "@/core/entry";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { emptyDatabase } from "@/server/db/test-database";
import { handleChanges, handleDelete, handleSave } from "@/server/entries/handler";
import { testBucket } from "@/server/photos/test-files";
import { createEntriesClient, type Unsaved } from "./entries-client";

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
/** The IDs the server was asked to delete. */
let deletions: string[];
beforeEach(async () => {
  db = await emptyDatabase();
  await db.insert(users).values(["ada", "grace"].map((id) => ({ id, name: id, email: `${id}@example.com` })));
  storage = new FakeStorage();
  network = [];
  signedIn = "ada";
  deletions = [];
}, 60_000);

// The real server, with only the network between them made up.
async function send(path: string, init: RequestInit): Promise<Response> {
  if (init.method === "DELETE") deletions.push(path.split("/")[4]);
  const fate = network.shift() ?? "ok";
  if (fate instanceof Response) return fate;
  if (fate === "lost") throw new TypeError("Load failed");
  const request = new Request(`https://kairoscope.test${path}`, init);
  const backend = { who: async () => ({ id: signedIn }), db: () => db, files: () => testBucket().files };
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
const lost = <T extends { ok: boolean }>(answer: T) => {
  if (answer.ok) throw new Error("Expected a failure");
  return answer as Extract<T, { ok: false }>;
};
/** Another device of the same person's. */
const otherPhone = () => createEntriesClient({ userId: "ada", storage: new FakeStorage(), fetch: send });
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
    must(await client().retry(unsaved));
    expect(client().unsaved()).toEqual([]);
  });

  test("when the entry is refused, on the phone or by the server", async () => {
    const future = { ...rain, timing: { ...rain.timing, start: { v: 1, from: { year: 9999 }, about: false } as const } };
    const open = client();
    let failed = lost(await open.save(ID, future));
    expect(failed).toMatchObject({ error: "date_in_future", message: "That has not happened yet." });
    expect(client().unsaved()).toMatchObject([{ content: future }]);
    for (const [response, error] of [
      [Response.json({ error: "signed_out", message: "You are signed out." }, { status: 401 }), "signed_out"],
      [new Response("<h1>Bad gateway</h1>", { status: 502 }), "unavailable"],
      [new Response("<h1>A sign-in page</h1>"), "unavailable"],
      [Response.json({ hello: 1 }), "unavailable"],
    ] as const) {
      network = [response];
      failed = lost(await open.retry(failed.unsaved, rain));
      expect(failed.error).toBe(error);
      expect(client().unsaved()).toEqual([failed.unsaved]);
    }
    must(await open.retry(failed.unsaved));
    expect(client().unsaved()).toEqual([]);
  });

  test("when the phone's storage is full, without losing the older text in it", async () => {
    network = ["lost", "lost"];
    const open = client();
    const first = lost(await open.save(ID, rain));
    storage.full = true;
    const second = lost(await open.retry(first.unsaved, named("Hail")));
    expect(open.unsaved()).toMatchObject([{ content: { name: "Hail" } }]);
    expect([open.lasts(first.unsaved), client().lasts(first.unsaved)]).toEqual([false, true]);
    // After a reload, what was in storage is still there.
    expect(client().unsaved()).toMatchObject([{ content: rain }]);
    must(await open.retry(second.unsaved));
    expect(open.unsaved()).toEqual([]);
  });

  test("and is not offered to someone else on the same phone", async () => {
    network = ["lost"];
    await client().save(ID, rain);
    expect(client("grace").unsaved()).toEqual([]);
    expect(client().unsaved()).toHaveLength(1);
  });

  test("when the entry changed or was deleted on another device", async () => {
    const open = client();
    const { entry } = must(await open.save(ID, rain));
    const { entry: theirs } = must(await otherPhone().save(ID, named("Hail"), entry));
    const conflict = lost(await open.save(ID, named("Snow"), entry));
    expect(conflict).toMatchObject({ error: "changed_elsewhere", entry: theirs });
    expect(await stored()).toEqual([theirs]);
    // Their choice to keep their own.
    const { entry: ours } = must(await open.retry(conflict.unsaved, undefined, theirs));
    expect(ours.name).toBe("Snow");
    await otherPhone().remove(ID);
    expect(await open.save(ID, named("Sleet"), ours)).toMatchObject({ error: "deleted" });
    expect(open.unsaved()).toMatchObject([{ content: { name: "Sleet" } }]);
  });

  test("when the same entry is saved without it, from this page or another", async () => {
    const open = client();
    const { entry } = must(await open.save(ID, rain));
    network = ["lost"];
    await open.save(ID, { ...rain, words: "Much more of it." }, entry);
    const { entry: renamed } = must(await open.save(ID, named("Hail"), entry));
    must(await client().save(ID, named("Snow"), renamed));
    expect(open.unsaved()).toMatchObject([{ content: { words: "Much more of it." } }]);
  });

  test("when more was typed while a try was on its way", async () => {
    const open = client();
    network = ["lost"];
    const { unsaved } = lost(await open.save(ID, rain));
    const first = open.retry(unsaved);
    network = ["ok", "lost"];
    await open.retry(unsaved, named("Hail"));
    await first;
    expect(open.unsaved()).toMatchObject([{ content: { name: "Hail" } }]);
  });
});

describe("a try that meets its own earlier save, once the person has moved on", () => {
  const landed = async () => {
    const open = client();
    network = ["answer lost"];
    return { open, unsaved: lost(await open.save(ID, rain)).unsaved };
  };

  test("does not take the place of newer text", async () => {
    const { open, unsaved } = await landed();
    const retrying = open.retry(unsaved, named("Hail"));
    network = ["lost"];
    await open.retry(unsaved, named("Snow"));
    expect((await retrying).ok).toBe(false);
    expect(open.unsaved()).toMatchObject([{ content: { name: "Snow" } }]);
  });

  test("does not bring back what was discarded", async () => {
    const { open, unsaved } = await landed();
    const retrying = open.retry(unsaved, named("Hail"));
    open.discard(unsaved);
    expect((await retrying).ok).toBe(false);
    expect(open.unsaved()).toEqual([]);
    expect(await stored()).toMatchObject([{ name: "Rain" }]);
  });
});

test("discarded text leaves the phone", async () => {
  const open = client();
  network = ["lost"];
  const { unsaved } = lost(await open.save(ID, rain));
  open.discard(unsaved);
  expect(storage.length).toBe(0);
});

test("deleting an entry takes what was typed for it along, but not what was typed for another", async () => {
  const open = client();
  const { entry } = must(await open.save(ID, rain));
  network = ["lost", "lost", "lost"];
  await open.save(ID, named("Hail"), entry);
  await open.save("7f0c1d8e-93f7-4a7b-8f41-1c4a5b6d7e8f", named("Snow"));
  expect((await open.remove(ID)).ok).toBe(false);
  expect(open.unsaved()).toHaveLength(2);
  must(await open.remove(ID));
  expect(open.unsaved()).toMatchObject([{ content: { name: "Snow" } }]);
});

test("a page left open while someone else signs in neither saves into their account nor reads it", async () => {
  const open = client();
  signedIn = "grace";
  expect(await open.save(ID, rain)).toMatchObject({ error: "another_person" });
  expect(await open.remove(ID)).toMatchObject({ error: "another_person" });
  expect(await open.changes()).toMatchObject({ error: "another_person" });
  expect(must(await client("grace").changes())).toMatchObject({ entries: [], deleted: [] });
  expect(client().unsaved()).toMatchObject([{ content: rain }]);
});

describe("a save whose answer was lost", () => {
  test("does not look like someone else's change to the next try, even after a reload", async () => {
    network = ["answer lost", "answer lost"];
    const open = client();
    const first = lost(await open.save(ID, rain));
    await open.retry(first.unsaved, named("Hail"));
    // The second was refused, since the first had arrived.
    expect(await stored()).toMatchObject([{ name: "Rain" }]);
    const [unsaved] = client().unsaved();
    must(await client().retry(unsaved, named("Snow")));
    expect(await stored()).toMatchObject([{ name: "Snow" }]);
    expect(client().unsaved()).toEqual([]);
  });

  test("still does not overwrite what someone else did after it", async () => {
    network = ["answer lost"];
    const { unsaved } = lost(await client().save(ID, rain));
    const [entry] = await stored();
    must(await otherPhone().save(ID, named("Hail"), entry));
    expect(await client().retry(unsaved, named("Snow"))).toMatchObject({ error: "changed_elsewhere" });
    expect(await stored()).toMatchObject([{ name: "Hail" }]);
  });

  test("does not let an older draft overwrite someone else's change", async () => {
    const open = client();
    const { entry } = must(await open.save(ID, rain));
    network = ["lost"];
    const old = lost(await open.save(ID, named("Old draft"), entry));
    const { entry: theirs } = must(await otherPhone().save(ID, named("Hail"), entry));
    network = ["lost"];
    await open.save(ID, named("Snow"), theirs);
    expect(await open.retry(old.unsaved)).toMatchObject({ error: "changed_elsewhere" });
    expect(await stored()).toEqual([theirs]);
  });

  test("cannot undo what the person took back, however late it arrives", async () => {
    const open = client();
    const { entry } = must(await open.save(ID, rain));
    network = ["late"];
    let failed = lost(await open.save(ID, named("Hail"), entry));
    const { entry: back } = must(await open.retry(failed.unsaved, rain));
    expect((await arrive()).status).toBe(409);
    expect(await stored()).toMatchObject([{ name: "Rain", changedAt: entry.changedAt }]);

    // The same, when the late one was itself sent on top of a save whose answer was lost.
    network = ["answer lost", "ok", "late"];
    failed = lost(await open.save(ID, named("Snow"), back));
    failed = lost(await open.retry(failed.unsaved, named("Hail")));
    must(await open.retry(failed.unsaved, named("Snow")));
    expect((await arrive()).status).toBe(409);
    expect(await stored()).toMatchObject([{ name: "Snow" }]);
  });
});

describe("what is still being typed", () => {
  test("is kept without being sent, letter by letter, as one draft", async () => {
    const mine = client();
    const first = mine.keep({ id: ID, content: named("R"), base: null, when: "by the lake" });
    const second = mine.keep({ id: ID, content: named("Rain"), base: null, when: undefined }, first);
    expect(await stored()).toEqual([]);
    const kept = client().unsaved();
    expect(kept.map(({ content, when }) => [content.name, when])).toEqual([["Rain", undefined]]);
    must(await mine.retry(second));
    expect([mine.unsaved(), (await stored()).map(({ name }) => name)]).toEqual([[], ["Rain"]]);
  });

  test("is offered back to the one who typed it, and to nobody else", () => {
    client("ada").keep({ id: ID, content: named("Rain"), base: null });
    expect([client("ada").unsaved().length, client("grace").unsaved().length]).toEqual([1, 0]);
  });

  test("after a failed save, more typing stays the same draft", async () => {
    const mine = client();
    network = ["lost"];
    const { unsaved } = lost(await mine.retry(mine.keep({ id: ID, content: named("Rain"), base: null })));
    const more = mine.keep({ id: ID, content: named("Rain again"), base: null }, unsaved);
    expect(mine.unsaved().length).toBe(1);
    must(await mine.retry(more));
    expect((await stored()).map(({ name }) => name)).toEqual(["Rain again"]);
  });
});

describe("thrown away", () => {
  const nothing = () => false;
  const throwAway = (draft: Unsaved, there?: Entry, isUsed = false) => client().throwAway(draft, there, isUsed);
  /** What person.ts does once the server can be reached: it reads, and then settles what was thrown away. */
  const settle = async (from = client(), isUsed: (id: string) => boolean = nothing) =>
    from.settleThrown(new Map((await stored()).map((entry) => [entry.id, entry])), isUsed);
  /** Something new, sent, with no answer. */
  const unanswered = async (fate: "answer lost" | "lost" | "late" = "answer lost") => {
    network = [fate];
    return lost(await client().save(ID, rain)).unsaved;
  };

  describe("a change never deletes the entry", () => {
    let entry: Entry;
    beforeEach(async () => void ({ entry } = must(await client().save(ID, rain))));
    afterEach(async () => {
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
      expect([deletions, client().thrown()]).toEqual([[], []]);
      expect((await stored()).map(({ id }) => id)).toEqual([ID]);
    });

    test.each(["answer lost", "lost", "late"] as const)("when its save was: %s", async (fate) => {
      network = [fate];
      throwAway(lost(await client().save(ID, named("Hail"), entry)).unsaved);
      expect(client().unsaved()).toEqual([]);
    });

    test("when it found its own earlier save on the server", async () => {
      network = ["answer lost", "ok", "answer lost"];
      const { unsaved } = lost(await client().save(ID, named("Hail"), entry));
      throwAway(lost(await client().retry(unsaved, named("Snow"))).unsaved);
    });

    test("when it goes back to what was there", async () => {
      network = ["answer lost", "ok", "answer lost"];
      const { unsaved } = lost(await client().save(ID, named("Hail"), entry));
      throwAway(lost(await client().retry(unsaved, rain)).unsaved);
    });
  });

  describe("something new that turned out to be kept is left alone", () => {
    afterEach(async () => {
      expect([deletions, client().thrown()]).toEqual([[], []]);
      expect(await stored()).toHaveLength(1);
    });

    test("when another device changed it", async () => {
      const unsaved = await unanswered();
      const [entry] = await stored();
      must(await otherPhone().save(ID, named("Hail"), entry));
      throwAway(unsaved);
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
    });

    test("when the person put theirs on top of what another device had", async () => {
      // Its first save landed, and a second found it there and got no answer either.
      const first = await unanswered();
      network = ["ok", "lost"];
      const second = lost(await client().retry(first, named("Sleet"))).unsaved;
      must(await otherPhone().save(ID, named("Hail"), (await stored())[0]));
      const { unsaved, entry: theirs } = lost(await client().retry(second));
      network = ["answer lost"];
      const mine = lost(await client().retry(unsaved, named("Snow"), theirs)).unsaved;
      expect(await stored()).toMatchObject([{ name: "Snow" }]);
      throwAway(mine);
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
    });

    test("when it has photos", async () => {
      throwAway(await unanswered());
      expect(await settle(client(), (id) => id === ID)).toMatchObject({ ok: true, deleted: [] });
    });

    test("when something else was typed for it since", async () => {
      const unsaved = await unanswered();
      const [entry] = await stored();
      client().keep({ id: ID, content: named("Hail"), base: entry });
      throwAway(unsaved);
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
      expect(client().unsaved()).toMatchObject([{ content: { name: "Hail" } }]);
    });

    test("when the person was told so for a change of it, and an old draft with the same words is still around", async () => {
      const first = await unanswered();
      network = ["lost"];
      const old = lost(await client().retry(first, named("Hail"))).unsaved;
      // It shows up on the line, and they put it right there.
      must(await client().save(ID, named("Hail"), (await stored())[0]));
      expect(client().takesAlong(old, (await stored())[0], false)).toBe(false);
      throwAway(old);
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
    });

    test("when the person was told so on another page, and this one still has the draft", async () => {
      const unsaved = await unanswered();
      must(await client().retry(unsaved));
      throwAway(client().keep({ id: ID, content: rain, base: null }, unsaved));
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
    });

    test("when the person was told so at once, and another page tried its own copy after that", async () => {
      const open = client().keep({ id: ID, content: rain, base: null });
      must(await client().retry(open));
      network = ["lost"];
      throwAway(lost(await client().retry(open)).unsaved);
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
    });

    test("when the person was told so without a save", async () => {
      const unsaved = await unanswered();
      client().rememberKept(ID);
      throwAway(unsaved);
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
    });

    test("and what is known to stay is not taken off the line meanwhile", async () => {
      const unsaved = await unanswered();
      const [entry] = await stored();
      throwAway(unsaved, { ...entry, name: "Hail" });
      expect(client().thrown()).toEqual([]);
      throwAway(unsaved, entry, true);
      expect(client().thrown()).toEqual([]);
    });

    test("when it is thrown away here while another page is keeping it", async () => {
      const unsaved = await unanswered();
      const keeping = client().retry(unsaved);
      throwAway(unsaved);
      must(await keeping);
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
    });

    test("when it is kept after all, from another page", async () => {
      const unsaved = await unanswered("lost");
      throwAway(unsaved);
      must(await client().retry(unsaved));
      expect(await settle()).toMatchObject({ ok: true, deleted: [] });
    });
  });

  test("something new that was never sent is only dropped", async () => {
    throwAway(client().keep({ id: ID, content: rain, base: null }));
    expect([storage.length, client().thrown()]).toEqual([0, []]);
  });

  test("something new that the server refused is only dropped", async () => {
    network = [Response.json({ error: "signed_out", message: "You are signed out." }, { status: 401 })];
    const { unsaved } = lost(await client().save(ID, rain));
    throwAway(unsaved);
    expect([storage.length, client().thrown()]).toEqual([0, []]);
  });

  test("a refusal does not make an earlier try with no answer forgotten", async () => {
    const unsaved = await unanswered();
    network = [Response.json({ error: "signed_out", message: "You are signed out." }, { status: 401 })];
    throwAway(lost(await client().retry(unsaved)).unsaved);
    expect(client().thrown()).toEqual([ID]);
  });

  test.each(["answer lost", "lost"] as const)("something new is gone when its save was: %s", async (fate) => {
    throwAway(await unanswered(fate));
    expect(client().unsaved()).toEqual([]);
    expect(await settle()).toMatchObject({ ok: true, deleted: [{ id: ID }] });
    expect(await stored()).toEqual([]);
    expect(storage.length).toBe(0);
  });

  test("something new is gone when its save arrives after that", async () => {
    throwAway(await unanswered("late"));
    must(await settle());
    expect((await arrive()).status).toBe(410);
    expect(await stored()).toEqual([]);
  });

  test("something new is gone when a second try had found the first on the server, even after a reload", async () => {
    const unsaved = await unanswered();
    network = ["ok", "answer lost"];
    await client().retry(unsaved, named("Hail"));
    const [again] = client().unsaved();
    expect([again.base !== null, isNewDraft(again)]).toEqual([true, true]);
    throwAway(again);
    expect(await settle()).toMatchObject({ ok: true, deleted: [{ id: ID }] });
    expect(await stored()).toEqual([]);
  });

  test("it is remembered until the server has answered, through a reload", async () => {
    throwAway(await unanswered());
    const there = new Map((await stored()).map((entry) => [entry.id, entry]));
    for (const fate of ["lost", "answer lost"] as const) {
      network = [fate];
      expect(await client().settleThrown(there, nothing)).toMatchObject({ ok: false, deleted: [] });
      expect(client().thrown()).toEqual([ID]);
    }
    expect(await client().settleThrown(there, nothing)).toMatchObject({ ok: true, deleted: [{ id: ID }] });
    expect(client().thrown()).toEqual([]);
  });

  test("several go one at a time, each after a read of its own", async () => {
    const OTHER = "7f0c1d8e-93f7-4a7b-8f41-1c4a5b6d7e8f";
    network = ["answer lost", "answer lost"];
    for (const id of [ID, OTHER]) throwAway(lost(await client().save(id, rain)).unsaved);
    expect(await settle()).toMatchObject({ ok: false, deleted: [{ id: ID }] });
    expect(await settle()).toMatchObject({ ok: true, deleted: [{ id: OTHER }] });
    expect([await stored(), storage.length]).toEqual([[], 0]);
  });

  test("nobody else deletes it, and it waits for the one who threw it away", async () => {
    throwAway(await unanswered());
    const there = new Map((await stored()).map((entry) => [entry.id, entry]));
    signedIn = "grace";
    expect(client("grace").thrown()).toEqual([]);
    await client("grace").settleThrown(new Map(), nothing);
    expect(deletions).toEqual([]);
    // A page of the first one's, still open: the server refuses it.
    expect(await client().settleThrown(there, nothing)).toMatchObject({ ok: false });
    expect(must(await client("grace").changes())).toMatchObject({ entries: [], deleted: [] });
    signedIn = "ada";
    expect(await stored()).toHaveLength(1);
    must(await settle());
    expect(await stored()).toEqual([]);
  });
});
