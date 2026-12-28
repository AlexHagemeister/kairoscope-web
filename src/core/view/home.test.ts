import { describe, expect, test } from "bun:test";
import { add, BIG_BANG, diffSeconds, fromUnixMs, moment, YEAR_SECONDS as YEAR, type Moment } from "../time";
import { CLOSEST, endOf, glideHome, HOME, isHome, startReturn, stepReturn, strengthOf, travel, widest, type Gaze, type Return } from "./index";

const NOW = fromUnixMs(Date.parse("2026-12-27T20:00:05.123Z"));
const FRAME = 1000 / 60;
const at = (when: Moment, secPerPx: number): Gaze => ({ offset: moment(when.day - NOW.day, when.sec - NOW.sec), secPerPx });
const yearsAgo = (years: number, secPerPx: number): Gaze => ({ offset: moment(-Math.round(years * 365.25), 0), secPerPx });

/** The whole way, frame by frame. */
function goHome(gaze: Gaze, calm = false) {
  const frames: { gaze: Gaze; strength: number }[] = [];
  let way: Return | null = startReturn(gaze, NOW, calm);
  while (way) {
    const step = stepReturn(way, gaze, FRAME, add(NOW, (frames.length * FRAME) / 1000));
    ({ gaze, next: way } = step);
    frames.push({ gaze, strength: strengthOf(way) });
    if (frames.length > 1000) throw new Error("It never arrives");
  }
  return frames;
}

test("from ordinary distances it is the glide Alex tuned, frame by frame", () => {
  // Up to hundreds of screens away. The second and third are all of time, and a whole life.
  for (const from of [travel(HOME, -31), travel(HOME, 99_000), at(BIG_BANG, widest(NOW, 390)), yearsAgo(80, YEAR / 100), yearsAgo(5000, YEAR)]) {
    let gaze = from;
    for (const frame of goHome(from)) {
      gaze = glideHome(gaze, FRAME);
      expect(frame).toEqual({ gaze, strength: 1 });
    }
    expect(isHome(gaze)).toBe(true);
    expect(gaze.secPerPx).toBe(from.secPerPx);
  }
});

test("from very far it draws out first, and arrives no closer than the line opens at", () => {
  for (const from of [travel(HOME, -101_000), at(add(BIG_BANG, 0.01), CLOSEST), yearsAgo(66e6, 3600), yearsAgo(-3e9, YEAR)]) {
    const frames = goHome(from);
    expect(Math.max(...frames.map(({ gaze }) => gaze.secPerPx))).toBeGreaterThan(100 * from.secPerPx);
    expect(frames.at(-1)!.gaze).toEqual({ ...HOME, secPerPx: Math.max(from.secPerPx, HOME.secPerPx) });
  }
});

describe("when the phone asks for less motion", () => {
  test("the line fades out, changes place once while nothing shows, and fades in", () => {
    for (const from of [travel(HOME, -400), at(add(BIG_BANG, 0.01), CLOSEST), yearsAgo(66e6, 3600)]) {
      const frames = goHome(from, true);
      const moves = frames.flatMap(({ gaze }, i) => (gaze === (frames[i - 1]?.gaze ?? from) ? [] : [i]));
      expect(moves).toHaveLength(1);
      expect(frames[moves[0]].strength).toBeLessThan(0.02);
      for (let i = 1; i < frames.length; i++) {
        expect(Math.abs(frames[i].strength - frames[i - 1].strength)).toBeLessThan(0.1);
      }
      expect(isHome(frames.at(-1)!.gaze)).toBe(true);
    }
  });

  test("nothing fades when there is nowhere to go", () => {
    expect(startReturn(HOME, NOW, true)).toBeNull();
    for (const { strength } of goHome(travel(HOME, -0.3), true)) expect(strength).toBe(1);
  });
});

test("at every moment of the way, one can ask where it will end", () => {
  for (const calm of [false, true]) {
    for (const from of [travel(HOME, -400), yearsAgo(80, YEAR / 100), at(add(BIG_BANG, 0.01), CLOSEST), yearsAgo(66e6, 3600)]) {
      const end = goHome(from, calm).at(-1)!.gaze;
      let gaze = from;
      let frames = 0;
      for (let way = startReturn(gaze, NOW, calm); way; frames++) {
        expect(endOf(way, gaze)).toEqual(end);
        ({ gaze, next: way } = stepReturn(way, gaze, FRAME, add(NOW, (frames * FRAME) / 1000)));
      }
      expect(frames).toBeGreaterThan(10);
      expect(gaze).toEqual(end);
    }
  }
});

test("a return starts from where one was, even at the closest zoom", () => {
  const from = at(add(BIG_BANG, 0.01), CLOSEST);
  const { gaze } = stepReturn(startReturn(from, NOW, false)!, from, 0, NOW);
  expect(Math.abs(diffSeconds(gaze.offset, from.offset)) / CLOSEST).toBeLessThan(0.01);
});
