import { afterEach, beforeEach, expect, test } from "bun:test";
import { knownHere, nextHint, rememberKnown, shownBy, type Hint, type Known } from "./hints";

const NOTHING: Known = { see: false, travel: false, zoom: false, now: false, add: false };
const line = { historyOn: true, canAdd: true };

let stored: Map<string, string>;
const before = globalThis.localStorage;
const put = (value: unknown) => Object.defineProperty(globalThis, "localStorage", { value, configurable: true, writable: true });
beforeEach(() => {
  stored = new Map();
  put({ getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key) });
});
afterEach(() => put(before));

test("one thing at a time, each once the last was done, and then nothing", () => {
  const said: (Hint | null)[] = [];
  let known = NOTHING;
  for (let hint = nextHint(known, line); hint; hint = nextHint(known, line)) {
    said.push(hint);
    known = { ...known, [hint]: true };
  }
  expect(said).toEqual(["see", "travel", "zoom", "now", "add"]);
});

test("what was done before its turn is not taught", () => {
  expect(nextHint({ ...NOTHING, see: true, travel: true }, line)).toBe("zoom");
  expect(nextHint({ ...NOTHING, see: true, zoom: true }, line)).toBe("travel");
});

test("history that is off is not pointed at, and adding only where it can be done", () => {
  expect(nextHint(NOTHING, { ...line, historyOn: false })).toBe("travel");
  expect(nextHint({ ...NOTHING, see: true, travel: true, zoom: true }, { ...line, canAdd: false })).toBeNull();
});

test("a pinch answers the hint about zooming, and only that one", () => {
  expect(shownBy("pinch", "see")).toBeNull();
  expect(shownBy("pinch", "zoom")).toBe("zoom");
  expect(shownBy("slide", "see")).toBe("zoom");
  expect(shownBy("travel", "zoom")).toBe("travel");
});

test("a new device knows nothing, and remembers what was done", () => {
  expect(knownHere()).toEqual(NOTHING);
  rememberKnown("see");
  expect(knownHere()).toEqual({ ...NOTHING, see: true });
  rememberKnown("travel");
  expect(knownHere()).toEqual({ ...NOTHING, see: true, travel: true });
});

test("a device from before is not taught again what its row always said", () => {
  stored.set("kairoscope.history-seen", "1");
  expect(knownHere()).toEqual({ see: true, travel: true, zoom: true, now: false, add: false });
  stored.set("kairoscope.tapped-line", "1");
  // There was a "+" for this moment then, and now there is the dot.
  expect(nextHint(knownHere(), line)).toBe("now");
  rememberKnown("now");
  expect(nextHint(knownHere(), line)).toBeNull();
});

test("nor is one that had turned history off", () => {
  stored.set("kairoscope.history-off", "1");
  expect(knownHere()).toEqual({ ...NOTHING, travel: true, zoom: true });
});

test("without storage everything still works", () => {
  put(undefined);
  expect(knownHere()).toEqual(NOTHING);
  rememberKnown("see");
});
