import { expect, test } from "bun:test";
import { fromUnixMs, moment } from "../time";
import { flight, HOME, pxFromNow, startReturn, stepReturn, travel, type Gaze } from "./index";
import { looksStill } from "./still";

const FRAME = 1000 / 60;
const now = fromUnixMs(Date.parse("2026-12-27T20:00:05.400Z"));

test("a slow crawl is still, by travel or by zoom, and half a px a frame is not", () => {
  expect(looksStill(HOME, HOME, FRAME)).toBe(true);
  expect(looksStill(HOME, travel(HOME, 0.3), FRAME)).toBe(true);
  expect(looksStill(HOME, travel(HOME, -0.5), FRAME)).toBe(false);
  expect(looksStill(HOME, { ...HOME, secPerPx: HOME.secPerPx * 1.0005 }, FRAME)).toBe(true);
  expect(looksStill(HOME, { ...HOME, secPerPx: HOME.secPerPx / 1.01 }, FRAME)).toBe(false);
  // Both count together, and a longer frame may go further.
  expect(looksStill(HOME, { ...travel(HOME, 0.2), secPerPx: HOME.secPerPx * 1.0006 }, FRAME)).toBe(false);
  expect(looksStill(HOME, travel(HOME, -0.5), 2 * FRAME)).toBe(true);
});

/** For each frame, whether the line looks still. */
const watch = (gazes: Gaze[]) => gazes.slice(1).map((gaze, i) => looksStill(gazes[i], gaze, FRAME));

test("a flight can be seen but for its first and last moments", () => {
  for (const to of [travel(HOME, -100), travel(HOME, -3000), { offset: moment(-3000, 0), secPerPx: 86400 }]) {
    const steps = Array.from({ length: 55 }, (_, i) => i / 54);
    const seen = watch(steps.map((t) => flight(HOME, to, t * t * (3 - 2 * t))));
    expect(seen.slice(5, -5)).not.toContain(true);
  }
});

test("a glide home looks still only for its last few px", () => {
  const frames: Gaze[] = [travel(HOME, -400)];
  for (let going: ReturnType<typeof startReturn> | null = startReturn(frames[0], now, false); going;) {
    const step = stepReturn(going, frames.at(-1)!, FRAME, now);
    frames.push(step.gaze);
    going = step.next;
  }
  const seen = watch(frames);
  const left = frames.slice(1).map((gaze) => Math.abs(pxFromNow(gaze)));
  expect(seen.some((still, i) => still && left[i] > 4)).toBe(false);
  expect(seen.some((still, i) => still && left[i] > 1)).toBe(true);
});
