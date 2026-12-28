import { expect, test } from "bun:test";
import { add, diffSeconds, fromUnixMs } from "../time";
import { flight, gazeOver, HOME, travel, viewOf, xOf, type Gaze } from "./index";

const NOW = fromUnixMs(Date.UTC(2026, 11, 27, 18));
const WIDTH = 390;
const YEAR = 31_556_952;

test("two instants stand where asked, around the middle", () => {
  const from = add(NOW, -9 * YEAR);
  const to = add(NOW, -8 * YEAR);
  const view = viewOf(gazeOver(from, to, 0.6, NOW, WIDTH), NOW, WIDTH);
  expect(xOf(from, view)).toBeCloseTo(WIDTH * 0.2, 6);
  expect(xOf(to, view)).toBeCloseTo(WIDTH * 0.8, 6);
});

test("one instant alone is looked at as closely as the line goes, and no closer", () => {
  expect(gazeOver(NOW, NOW, 0.6, NOW, WIDTH).secPerPx).toBeGreaterThan(0);
});

test("on the way, one place stands still and the zoom never turns back", () => {
  const from: Gaze = { ...travel({ ...HOME, secPerPx: YEAR / 40 }, -200) };
  const to = gazeOver(add(NOW, -9 * YEAR), add(NOW, -8.9 * YEAR), 0.6, NOW, WIDTH);
  // Where both ends of the flight show the same instant.
  const [a, b] = [viewOf(from, NOW, WIDTH), viewOf(to, NOW, WIDTH)];
  const still = WIDTH / 2 + diffSeconds(b.center, a.center) / (a.secPerPx - b.secPerPx);
  const there = add(a.center, (still - WIDTH / 2) * a.secPerPx);
  let last = Infinity;
  for (let t = 0; t <= 1; t += 0.05) {
    const gaze = flight(from, to, t);
    expect(xOf(there, viewOf(gaze, NOW, WIDTH))).toBeCloseTo(still, 2);
    expect(gaze.secPerPx).toBeLessThan(last);
    last = gaze.secPerPx;
  }
  expect(flight(from, to, 1)).toBe(to);
});

test("at the same zoom it slides", () => {
  const to = travel(HOME, -100);
  expect(diffSeconds(flight(HOME, to, 0.5).offset, HOME.offset)).toBeCloseTo(-50 / 60, 9);
});
