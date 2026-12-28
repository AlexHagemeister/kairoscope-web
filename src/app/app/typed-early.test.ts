import { afterAll, beforeEach, expect, test } from "bun:test";
import {
  forgetIntent, forgetNote, keepNote, leaveIntent, likelyPerson, notesFor, notMine, rememberIntent, rememberPerson, takeIntent, type Typed,
} from "./typed-early";

const store = () => {
  const items = new Map<string, string>();
  return {
    full: false,
    getItem: (key: string) => items.get(key) ?? null,
    setItem(key: string, value: string) {
      if (this.full) throw new Error("QuotaExceededError");
      items.set(key, value);
    },
    removeItem: (key: string) => void items.delete(key),
    key: (i: number) => [...items.keys()][i] ?? null,
    get length() {
      return items.size;
    },
  };
};
const place = globalThis as unknown as { localStorage: unknown; sessionStorage: unknown };
const [before, realNow] = [[place.localStorage, place.sessionStorage], Date.now];
let phone: ReturnType<typeof store>;
beforeEach(() => {
  Date.now = realNow;
  place.localStorage = phone = store();
  place.sessionStorage = store();
});
afterAll(() => {
  Date.now = realNow;
  [place.localStorage, place.sessionStorage] = before;
});
const later = (minutes: number) => (Date.now = () => realNow() + minutes * 60_000);

const timing: Typed["timing"] = { start: { v: 1, from: { year: 2009 }, about: true }, end: null };
const typed: Typed = { timing, name: "Rain", words: "Everything smelled of it.", photos: 2 };

test("whoever goes to sign in from what they typed comes back to it, once", () => {
  keepNote("n", typed);
  rememberIntent({ timing, now: true, note: "n" });
  expect(takeIntent()).toEqual({ timing, now: true, note: "n", typed });
  expect([takeIntent(), notesFor("ada")]).toEqual([null, []]);
});

test("after sixteen minutes a time alone is forgotten, and what was typed is not", () => {
  rememberIntent({ timing });
  later(16);
  expect(takeIntent()).toBeNull();
  Date.now = realNow;
  keepNote("n", typed);
  rememberIntent({ timing, note: "n" });
  later(16);
  expect(takeIntent()).toBeNull();
  expect(notesFor("ada")).toMatchObject([{ typed }]);
});

test("what is typed stays when the tab is gone", () => {
  keepNote("n", typed);
  keepNote("m", { ...typed, name: "Hail" });
  place.sessionStorage = store();
  expect(notesFor(null).map((note) => note.typed.name).sort()).toEqual(["Hail", "Rain"]);
});

test("someone who comes back without signing in leaves nothing for the next one to come back to", () => {
  keepNote("n", typed);
  rememberIntent({ timing, note: "n" });
  leaveIntent();
  expect(takeIntent()).toBeNull();
  expect(notesFor("grace")).toHaveLength(1);
  // A time alone is nobody's words.
  rememberIntent({ timing });
  leaveIntent();
  expect(takeIntent()).toEqual({ timing });
});

test("a note someone says is not theirs is still there for the others", () => {
  keepNote("n", typed);
  notMine(notesFor("grace")[0], "grace");
  expect([notesFor("grace").length, notesFor("ada").length]).toEqual([0, 1]);
});

test("what was thrown away does not come back", () => {
  keepNote("n", typed);
  rememberIntent({ timing, note: "n" });
  forgetNote("n");
  expect(takeIntent()).toBeNull();
  forgetIntent();
  expect(notesFor(null)).toEqual([]);
});

test("says so when the phone refuses storage, and holds it for as long as the page is open", () => {
  expect(keepNote("n", typed)).toBe(true);
  phone.full = true;
  expect(keepNote("n", { ...typed, name: "Hail" })).toBe(false);
  expect(notesFor(null)[0].typed.name).toBe("Hail");
  forgetNote("n");
});

test("the person who was here last is known until someone signs out", () => {
  expect(likelyPerson()).toBeNull();
  rememberPerson("ada");
  expect(likelyPerson()).toBe("ada");
  rememberPerson(null);
  expect(likelyPerson()).toBeNull();
});
