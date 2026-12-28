// History near the Big Bang, where a distance from now is too coarse a number to place anything by.

import { describe, expect, test } from "bun:test";
import { history } from "../history";
import { add, BIG_BANG, civilFromDays, diffSeconds, fromUnixMs, UTC, type Zones } from "../time";
import { CLOSEST, widest } from "../view";
import { layout, prepare, type Item, type Prepared } from "./index";

const zones: Zones = { viewer: UTC, named: () => undefined };
const START = Date.UTC(2026, 11, 27, 20);
const room = { height: 844, top: 130, bottom: 90 };
const WIDTH = 390;
/** About as wide as names are drawn. */
const measure = (text: string) => text.length * 6.4;
const prepareAt = (items: readonly Item[], ms: number) => prepare(items, { zones, now: fromUnixMs(ms), room, measure });
/** What shows with the Big Bang `left` px from the left edge, clearly enough to read, and where its name is. */
const shown = (prepared: Prepared, secPerPx: number, left: number, now = fromUnixMs(START)) =>
  layout(prepared, { center: add(BIG_BANG, (WIDTH / 2 - left) * secPerPx), secPerPx, width: WIDTH }, now)
    .marks.filter((mark) => mark.opacity > 0.5 && mark.name && mark.name.opacity > 0.5 && mark.name.left < WIDTH - 30);

test("moments a fraction of a second apart keep their places, whenever the page was opened", () => {
  const at = (seconds: number): Item =>
    ({ id: String(seconds), kind: "history", name: "A moment", timing: { start: { after: [seconds, seconds], said: "x" }, end: null } });
  const items = [0.001, 0.01, 1, 10, 100].map(at);
  for (let second = 0; second < 130; second += 7) {
    const prepared = prepareAt(items, START + second * 1000 + 321);
    for (const seconds of [0.001, 0.01, 1, 10, 100]) {
      const mark = shown(prepared, seconds / 100, 100, fromUnixMs(START + second * 1000 + 900)).find(({ item }) => item.id === String(seconds));
      expect(mark?.center).toBeCloseTo(200, 3);
    }
  }
});

describe("zooming in on the beginning", () => {
  const items: Item[] = history.map(({ id, name, start, end, importance }) => ({ id, kind: "history", name, timing: { start, end }, importance }));
  const prepared = prepareAt(items, START);
  /** Dated from the Big Bang. */
  const early = new Set(history.filter(({ id, start }) => id !== "big-bang" && "after" in start).map(({ id }) => id));
  const zooms: number[] = [];
  for (let zoom = CLOSEST; zoom < widest(fromUnixMs(START), WIDTH); zoom *= 1.05) zooms.push(zoom);
  const companions = (zoom: number, left: number) => shown(prepared, zoom, left).filter(({ item }) => item.id !== "big-bang").map(({ item }) => item.id);

  test("the Big Bang is named at every zoom", () => {
    for (const zoom of zooms) expect(shown(prepared, zoom, 60).map(({ item }) => item.id)).toContain("big-bang");
  });

  test("everything in the first billion years shows somewhere", () => {
    const seen = new Set(zooms.flatMap((zoom) => companions(zoom, 60)));
    expect([...early].filter((id) => !seen.has(id))).toEqual([]);
  });

  test("something new comes before long, and never a crowd", () => {
    for (const left of [28, 100, WIDTH / 2]) {
      let empty = 0;
      let longest = 0;
      for (const zoom of zooms) {
        const names = companions(zoom, left);
        const count = names.length;
        expect(names.filter((id) => early.has(id)).length).toBeLessThanOrEqual(4);
        empty = count === 0 ? empty + 1 : 0;
        longest = Math.max(longest, empty);
      }
      // Less than one pinch across the screen.
      expect(1.05 ** longest).toBeLessThan(12);
    }
  });

  test("seen from far enough, only what stands apart from the Big Bang shows", () => {
    const now = fromUnixMs(START);
    const all = shown(prepared, widest(now, WIDTH), 28).map(({ item }) => item.id);
    expect(all).toContain("big-bang");
    // Dated from now, so the light takes nothing from it.
    for (const width of [320, 390, 430]) {
      const view = { center: now, secPerPx: widest(now, width), width };
      expect(layout(prepared, view, now).marks.find(({ item }) => item.id === "milky-way")?.opacity).toBe(1);
    }
    expect(all.filter((id) => ["hydrogen-nuclei", "helium-nuclei", "hydrogen-atoms", "first-stars"].includes(id))).toEqual([]);
  });
});

const placed = (ms: number): Item => ({
  id: "mine", kind: "own", name: "Before anything",
  timing: { start: { v: 1, from: { ...civilFromDays(BIG_BANG.day), hour: 0, minute: 0, second: Math.floor(ms / 1000), ms: ms % 1000, offsetMin: 0 }, about: false }, end: null },
});

test("an entry of a person's own, placed in the first moments, stands where it was put", () => {
  for (const ms of [2, 400, 7000, 33_000, 97_000, 399_000]) {
    for (let second = 0; second < 130; second += 7) {
      const prepared = prepareAt([placed(ms)], START + second * 1000 + 321);
const zoom = Math.min(0.01, ms / 1000 / 100);
      const mark = shown(prepared, zoom, 200 - ms / 1000 / zoom, fromUnixMs(START + second * 1000 + 900)).find(({ item }) => item.id === "mine");
      expect(Math.abs(mark!.center - 200)).toBeLessThan(26);
    }
  }
});

test("nor is it lost where seconds from now are too large to tell its place from the screen's", () => {
  for (let second = 1; second < 400; second++) {
    const prepared = prepareAt([placed(second * 1000)], START + 321);
    expect(shown(prepared, 0.01, 200 - second * 100).map(({ item }) => item.id)).toEqual(["mine"]);
  }
});

test("prepared times count from now, for history too", () => {
  const { history: [bigBang], epoch } = prepareAt([{ id: "b", kind: "history", name: "B", timing: { start: { after: [0, 0], said: "x" }, end: null } }], START);
  expect(bigBang!.from).toBe(diffSeconds(BIG_BANG, epoch));
  expect(bigBang!.anchor).toBe(bigBang!.from);
});
