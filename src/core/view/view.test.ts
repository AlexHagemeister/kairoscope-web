import { describe, expect, test } from "bun:test";
import { add, BIG_BANG, compare, diffSeconds, fromUnixMs, moment } from "../time";
import {
  CLOSEST, glideHome, HOME, isHome, isWidest, limit, momentAt, pxFromNow, rest, travel, viewOf, widest, xOf, zoom, type Gaze,
} from "./index";

const W = 390;
const NOW = fromUnixMs(Date.parse("2026-12-27T20:00:05.123Z"));
const YEAR = 31_557_600;

const lookingBack = (years: number, secPerPx: number): Gaze => ({ offset: moment(0, -years * YEAR), secPerPx });
const PLACES = [0, 1, 2000, 1e6, 66e6, 13.7e9];

describe("the present", () => {
  test("a gaze at rest is on now exactly, hours and clock jumps later", () => {
    for (const later of [0, 0.016, 3600, 9 * 3600, 400 * 86_400, -3600]) {
      const now = add(NOW, later);
      const gaze = limit(HOME, now, W);
      expect(gaze).toBe(HOME);
      expect(viewOf(gaze, now, W).center).toEqual(now);
      expect(xOf(now, viewOf(gaze, now, W))).toBe(W / 2);
    }
  });

  test("looking back moves the dot right, and it keeps its place on the line", () => {
    const view = viewOf(travel(HOME, -300), NOW, W);
    expect(xOf(NOW, view)).toBeCloseTo(W / 2 + 300, 3);
  });

  test("the glide home ends exactly on the present, from anywhere, at any frame rate", () => {
    for (const frame of [1000 / 120, 1000 / 60, 1000 / 30]) {
      for (const years of [1e-6, 3000, 13.787e9]) {
        let gaze = lookingBack(years, 1 / 60);
        let ms = 0;
        for (; !isHome(gaze); ms += frame) {
          const next = glideHome(gaze, frame);
          expect(Math.abs(pxFromNow(next))).toBeLessThan(Math.abs(pxFromNow(gaze)));
          gaze = next;
        }
        expect(ms).toBeLessThan(6500);
      }
    }
  });

  test("one 60 Hz frame of the glide is the prototype's", () => {
    expect(pxFromNow(glideHome(travel(HOME, -1000), 1000 / 60))).toBeCloseTo(-880, 3);
  });
});

describe("as now moves on", () => {
  const later = add(NOW, 9 * 3600 + 0.016);

  test("near the Big Bang the gaze rests on its time, exactly, at the closest zoom", () => {
    for (const at of [add(BIG_BANG, 0.5), add(moment(BIG_BANG.day + 138_795_000, 0), 0.25)]) {
      const gaze = { offset: moment(at.day - NOW.day, at.sec - NOW.sec), secPerPx: CLOSEST };
      const held = viewOf(rest(gaze, NOW, later), later, W).center;
      expect(diffSeconds(held, at) / CLOSEST).toBeCloseTo(0, 3);
    }
  });

  test("it rests anywhere while it holds on to something, and the present moves on", () => {
    const held = viewOf(rest(HOME, NOW, later, true), later, W);
    expect(xOf(NOW, held)).toBeCloseTo(W / 2, 6);
    expect(xOf(later, held)).toBeCloseTo(W / 2 + diffSeconds(later, NOW) * 60, 3);
  });

  test("anywhere else the past flows by, and the present stays the present", () => {
    expect(rest(HOME, NOW, later)).toBe(HOME);
    const past = lookingBack(66e6, 40);
    expect(rest(past, NOW, later)).toBe(past);
  });
});

describe("travel and zoom", () => {
  test("a one pixel drag is one pixel, at every depth and zoom", () => {
    for (const years of PLACES) {
      for (const secPerPx of [CLOSEST, 1 / 60, 3600, YEAR]) {
        const gaze = lookingBack(years, secPerPx);
        const moved = travel(gaze, -1);
        const was = viewOf(gaze, NOW, W);
        expect(xOf(was.center, viewOf(moved, NOW, W))).toBeCloseTo(W / 2 + 1, 3);
      }
    }
  });

  test("the instant under the fingers stays under them", () => {
    for (const years of PLACES) {
      for (const factor of [0.2, 0.97, 1, 1.03, 5]) {
        const gaze = lookingBack(years, 40);
        const held = momentAt(80, viewOf(gaze, NOW, W));
        const next = zoom(gaze, factor, 80, 95, NOW, W);
        expect(next.secPerPx).toBeCloseTo(40 * factor, 9);
        expect(xOf(held, viewOf(next, NOW, W))).toBeCloseTo(95, 3);
      }
    }
  });

  test("zooming far out and back in does not lose the instant", () => {
    let gaze = lookingBack(66e6, 1000);
    const held = momentAt(120, viewOf(gaze, NOW, W));
    while (gaze.secPerPx < widest(NOW, W) / 40) gaze = zoom(gaze, 4, 120, 120, NOW, W);
    while (gaze.secPerPx > 1000) gaze = zoom(gaze, Math.max(0.25, 1000 / gaze.secPerPx), 120, 120, NOW, W);
    expect(xOf(held, viewOf(gaze, NOW, W))).toBeCloseTo(120, 0);
  });

  test("a small zoom moves the view a little, also at the widest", () => {
    const out = limit({ offset: moment(-9e12, 0), secPerPx: widest(NOW, W) }, NOW, W);
    const near = zoom(out, 0.99, 195, 195, NOW, W);
    const back = zoom(near, 1.02, 195, 195, NOW, W);
    expect(isWidest(near, NOW, W)).toBe(false);
    expect(isWidest(back, add(NOW, 3600), W)).toBe(true);
    expect(pxFromNow(back)).toBeCloseTo(pxFromNow(out), 3);
  });
});

describe("the limits", () => {
  test("at full zoom-out all of time fits, with the dot in the middle, upright and sideways", () => {
    for (const width of [320, 390, 844]) {
      const gaze = zoom(HOME, 1e30, width / 2, width / 2, NOW, width);
      const view = viewOf(gaze, NOW, width);
      expect(xOf(NOW, view)).toBe(width / 2);
      expect(xOf(BIG_BANG, view)).toBeCloseTo(28, 6);
    }
  });

  test("the closest zoom is about a millisecond", () => {
    expect(zoom(HOME, 1e-30, 0, 0, NOW, W).secPerPx).toBe(CLOSEST);
  });

  test("travel stops at the Big Bang, and as far ahead, at every zoom", () => {
    for (const secPerPx of [CLOSEST, 1, YEAR, widest(NOW, W)]) {
      const back = limit({ offset: moment(-9e12, 0), secPerPx }, NOW, W);
      expect(viewOf(back, NOW, W).center).toEqual(BIG_BANG);
      const ahead = viewOf(limit({ offset: moment(9e12, 0), secPerPx }, NOW, W), NOW, W).center;
      expect(diffSeconds(ahead, NOW)).toBe(diffSeconds(NOW, BIG_BANG));
    }
  });

  test("turning the phone keeps the zoom inside the new screen", () => {
    const out = { ...HOME, secPerPx: widest(NOW, 390) };
    expect(limit(out, NOW, 844).secPerPx).toBe(widest(NOW, 844));
    expect(compare(limit(out, NOW, 844).offset, HOME.offset)).toBe(0);
  });
});
