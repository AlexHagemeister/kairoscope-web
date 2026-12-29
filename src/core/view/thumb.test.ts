import { describe, expect, test } from "bun:test";
import { add, BIG_BANG, fromUnixMs, moment, YEAR_SECONDS as YEAR } from "../time";
import {
  CLOSEST, HOME, isHome, isWidest, limit, pxFromNow, slid, thumbDown, thumbHolds, thumbTo, travel, viewOf, widest, xOf, type Gaze, type Thumb,
} from "./index";

const NOW = fromUnixMs(Date.parse("2026-12-28T20:00:05.123Z"));
const DEG = Math.PI / 180;
type Place = [x: number, y: number];

/** Goes along a path, `at` from 0 to 1, easing in and out as a hand does. */
function follow(at: (u: number) => Place, ms: number, hz = 60, tremble = 0) {
  let random = 7;
  const shake = () => ((random = (random * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * tremble;
  let thumb = thumbDown(...at(0), 0);
  let zoomed = 0;
  const meant: Thumb["means"][] = [];
  const steps = Math.round((ms * hz) / 1000);
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const [x, y] = at(u * u * u * (10 - 15 * u + 6 * u * u));
    const next = thumbTo(thumb, x + shake(), y + shake(), u * ms);
    zoomed += slid(thumb, next);
    thumb = next;
    if (thumb.means && meant.at(-1) !== thumb.means) meant.push(thumb.means);
  }
  return { meant, zoomed };
}
const line = (from: Place, to: Place) => (u: number): Place => [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u];
const up = (px: number) => line([300, 700], [300, 700 - px]);

describe("what a thumb means", () => {
  /** Each hand's thumb turns around a corner of the screen. `lean` is how far it leans in from upright. */
  const thumbs = [[385, 810, -1], [5, 810, 1]] as const;

  /** An arc around that corner, from one lean to another. */
  const arc = ([x, y, side]: (typeof thumbs)[number], length: number, from: number, to: number) => (u: number): Place => {
    const angle = side * (from + (to - from) * u) * DEG;
    return [x + length * Math.sin(angle), y - length * Math.cos(angle)];
  };

  test("its arc across the screen is travel, all the way", () => {
    for (const thumb of thumbs) {
      for (const length of [200, 260, 320]) {
        for (let lean = 0; lean <= 50; lean += 5) {
          for (const turns of [-60, -30, 30, 60]) {
            expect(follow(arc(thumb, length, lean, lean + turns), 350, 60, 1).meant).toEqual(["travel"]);
          }
        }
      }
    }
  });

  test("pulled in from the far side it sets out steeply, and is travel in the end", () => {
    for (const thumb of thumbs) {
      for (const length of [220, 280, 330]) {
        for (const lean of [45, 50, 55, 60]) {
          for (const to of [lean - 35, lean - 55]) {
            for (const ms of [200, 350, 700]) {
              expect(follow(arc(thumb, length, lean, to), ms, 60, 1).meant.at(-1)).toBe("travel");
            }
          }
        }
      }
    }
  });

  test("a drag that dips as the thumb lands is travel, all the way", () => {
    for (const dip of [6, 10, 12]) {
      for (const side of [1, -1]) {
        const at = (u: number): Place => [200 + side * Math.max(0, 200 * u - dip * 0.3), 600 + Math.min(dip, 200 * u)];
        expect(follow(at, 350, 60, 1).meant).toEqual(["travel"]);
      }
    }
  });

  test("stretching out and drawing in is a zoom, all the way", () => {
    for (const [x, y, side] of thumbs) {
      for (let lean = 0; lean <= 25; lean += 5) {
        const at = (length: number): Place => [x + side * length * Math.sin(lean * DEG), y - length * Math.cos(lean * DEG)];
        expect(follow(line(at(160), at(400)), 350, 60, 1).meant).toEqual(["zoom"]);
        expect(follow(line(at(400), at(160)), 350, 60, 1).meant).toEqual(["zoom"]);
      }
    }
  });

  test("nothing, until it has gone 20 px", () => {
    expect(follow(up(20), 200).meant).toEqual([]);
    expect(follow(up(21), 200).meant).toEqual(["zoom"]);
  });

  test("it turns after a stop, and only when it clearly goes the other way", () => {
    const after = (stopped: number, to: Place) => {
      let thumb = thumbDown(300, 700, 0);
      for (let i = 1; i <= 20; i++) thumb = thumbTo(thumb, 300, 700 - i * 10, i * 10);
      for (let i = 1; i <= 20; i++) thumb = thumbTo(thumb, 300 + (to[0] * i) / 20, 500 + (to[1] * i) / 20, 200 + stopped + i * 10);
      return thumb.means;
    };
    expect(after(200, [-100, 10])).toBe("travel");
    expect(after(200, [-100, 60])).toBe("zoom");
    expect(after(200, [-20, 0])).toBe("zoom");
    expect(after(50, [-100, 0])).toBe("zoom");
  });
});

describe("how far a slide zooms", () => {
  test("up is out, and down is in", () => {
    expect(follow(up(100), 300).zoomed).toBeGreaterThan(0);
    expect(follow(line([300, 400], [300, 500]), 300).zoomed).toBeLessThan(0);
  });

  test("the same at 60 and at 120 moves a second", () => {
    for (const ms of [250, 400, 1500]) {
      const slow = follow(up(300), ms, 60).zoomed;
      expect(Math.abs(follow(up(300), ms, 120).zoomed / slow - 1)).toBeLessThan(0.02);
    }
  });

  test("is precise when slow and far when swept", () => {
    // A finger's width, slowly, is under half again as close.
    expect(Math.exp(follow(up(44), 800).zoomed)).toBeLessThan(1.5);
    const swept = follow(up(300), 300).zoomed;
    expect(swept).toBeGreaterThan(2 * follow(up(300), 3000).zoomed);
    // Down the same way undoes it.
    expect(follow(line([300, 400], [300, 700]), 300).zoomed).toBeCloseTo(-swept, 6);
  });
});

describe("what holds still", () => {
  const slide = (gaze: Gaze, by: number, width = 390) => {
    const held = thumbHolds(gaze, NOW, width);
    for (let i = 0; i < 40; i++) gaze = limit(held.zoom(gaze, Math.exp(by / 40), held.x, held.x, NOW, width), NOW, width);
    return gaze;
  };

  test("home stays home, exactly, out to all of time and in to the closest", () => {
    const all = slide(HOME, 45);
    expect(isWidest(all, NOW, 390)).toBe(true);
    expect(isHome(all)).toBe(true);
    const close = slide(all, -60);
    expect(close.secPerPx).toBe(CLOSEST);
    expect(isHome(close)).toBe(true);
  });

  test("the present stays where it is while it is at the middle to the eye", () => {
    for (const px of [-29, -4, 12, 29]) {
      const gaze = travel(HOME, px);
      expect(pxFromNow(slide(gaze, 8))).toBeCloseTo(px, 6);
      expect(pxFromNow(slide(gaze, -5))).toBeCloseTo(px, 6);
    }
  });

  test("elsewhere, the time the caption tells", () => {
    const gaze = { offset: moment(-40_000, 0), secPerPx: YEAR / 390 };
    expect(slide(gaze, 3).offset).toEqual(gaze.offset);
    expect(slide(gaze, -9).offset).toEqual(gaze.offset);
  });

  test("the light, when it stands at the middle or just left of it, down to the closest zoom", () => {
    for (const x of [195, 180, 155]) {
      const secPerPx = widest(NOW, 390);
      const center = add(BIG_BANG, (195 - x) * secPerPx);
      const gaze = slide({ offset: moment(center.day - NOW.day, center.sec - NOW.sec), secPerPx }, -120);
      expect(gaze.secPerPx).toBe(CLOSEST);
      expect(xOf(BIG_BANG, viewOf(gaze, NOW, 390))).toBeCloseTo(195, 1);
    }
  });
});
