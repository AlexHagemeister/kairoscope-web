import { describe, expect, test } from "bun:test";
import { add, BIG_BANG, diffSeconds, fromUnixMs, moment, YEAR_SECONDS as YEAR } from "../time";
import { CLOSEST, HOME, homeFrom, isFar, journeyAt, travel, viewOf, widest, xOf, type Gaze, type Journey } from "./index";

const NOW = fromUnixMs(Date.parse("2026-12-27T20:00:05.123Z"));
const from = (yearsAgo: number, fromZoom: number, toZoom = Math.max(fromZoom, HOME.secPerPx)): Journey => ({
  from: moment(NOW.day - Math.round(yearsAgo * 365.25), NOW.sec), fromZoom, toZoom,
});
const JOURNEYS = [
  from(1, CLOSEST), from(2000, 1), from(66e6, 3600), from(66e6, YEAR), from(4.5e9, CLOSEST), from(-3e9, 60),
  { from: add(BIG_BANG, 0.01), fromZoom: CLOSEST, toZoom: HOME.secPerPx },
];
const FRAME = 1000 / 60;
/** Every frame of the way, with now moving on. */
function frames(journey: Journey): Gaze[] {
  const all: Gaze[] = [];
  for (let ms = 0; ; ms += FRAME) {
    const gaze = journeyAt(journey, ms, add(NOW, ms / 1000));
    if (!gaze) return all;
    all.push(gaze);
  }
}

test("only a return from hundreds of screens away is one. Nearer, the glide home is as it was", () => {
  for (const px of [31, 1000, 99_000]) expect(isFar(travel(HOME, -px))).toBe(false);
  expect(isFar(travel(HOME, -101_000))).toBe(true);
  // From all of time, and from the whole of a life, at the zooms that show them.
  expect(isFar({ offset: BIG_BANG, secPerPx: widest(NOW, 390) })).toBe(false);
  expect(isFar({ offset: moment(-80 * 365, 0), secPerPx: YEAR / 100 })).toBe(false);
});

describe("the way home from very far", () => {
  test("starts where one is, exactly, and ends on the present", () => {
    for (const journey of JOURNEYS) {
      const start = journeyAt(journey, 0, NOW)!;
      expect(start.secPerPx / journey.fromZoom).toBeCloseTo(1, 9);
      expect(Math.abs(xOf(journey.from, viewOf(start, NOW, 390)) - 195)).toBeLessThan(0.01);
      const last = frames(journey).at(-1)!;
      expect(last.secPerPx / journey.toZoom).toBeCloseTo(1, 1);
      expect(Math.abs(diffSeconds(last.offset, moment(0, 0)) / last.secPerPx)).toBeLessThan(1);
    }
  });

  test("takes between one and four seconds", () => {
    for (const journey of JOURNEYS) {
      const seconds = (frames(journey).length * FRAME) / 1000;
      expect(seconds).toBeGreaterThan(1);
      expect(seconds).toBeLessThan(4);
    }
  });

  test("draws out once until both ends are on the screen, and then closes in", () => {
    for (const journey of JOURNEYS) {
      const all = frames(journey);
      const top = all.reduce((most, gaze, i) => (gaze.secPerPx > all[most].secPerPx ? i : most), 0);
      for (let i = 1; i < all.length; i++) expect(all[i].secPerPx > all[i - 1].secPerPx).toBe(i <= top);
      const view = viewOf(all[top], NOW, 390);
      for (const end of [journey.from, NOW]) {
        expect(xOf(end, view)).toBeGreaterThan(20);
        expect(xOf(end, view)).toBeLessThan(370);
      }
      expect(all[top].secPerPx).toBeLessThanOrEqual(widest(NOW, 390) * 1.05);
    }
  });

  test("never leaps: from one frame to the next, what is in the middle stays on the screen", () => {
    for (const journey of JOURNEYS) {
      const all = frames(journey);
      for (let i = 1; i < all.length; i++) {
        const middle = viewOf(all[i - 1], NOW, 390).center;
        const x = xOf(middle, viewOf(all[i], NOW, 390));
        // While it draws out from a moment up close, now moves on by more than a screen a frame.
        if (all[i].secPerPx > 1) expect(Math.abs(x - 195)).toBeLessThan(60);
      }
    }
  });

  test("arrives no closer than the line opens at, and otherwise as close as one was", () => {
    const back = (secPerPx: number): Gaze => ({ offset: moment(-1e10, 0), secPerPx });
    expect(homeFrom(back(CLOSEST))).toEqual(HOME);
    expect(homeFrom(back(3600)).secPerPx).toBe(3600);
    expect(homeFrom(travel({ ...HOME, secPerPx: CLOSEST }, -500))).toEqual({ ...HOME, secPerPx: CLOSEST });
  });
});
