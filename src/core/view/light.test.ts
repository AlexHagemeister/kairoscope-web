import { describe, expect, test } from "bun:test";
import { add, BIG_BANG, diffSeconds, fromUnixMs, moment, YEAR_SECONDS as YEAR } from "../time";
import { CLOSEST, isWidest, limit, viewOf, widest, xOf, zoom, zoomFrom, type Gaze } from "./index";

const NOW = fromUnixMs(Date.parse("2026-12-27T20:00:05.123Z"));
const WIDTHS = [320, 375, 390, 430];
const allOfTime = (width: number): Gaze => ({ offset: moment(0, 0), secPerPx: widest(NOW, width) });
/** Looking so that the light stands at `x`. */
const withLightAt = (x: number, secPerPx: number, width = 390): Gaze => {
  const center = add(BIG_BANG, (width / 2 - x) * secPerPx);
  return { offset: moment(center.day - NOW.day, center.sec - NOW.sec), secPerPx };
};
const lightIn = (gaze: Gaze, width: number) => xOf(BIG_BANG, viewOf(gaze, NOW, width));
const placeOf = (years: number, gaze: Gaze, width: number) => xOf(add(BIG_BANG, years * YEAR), viewOf(gaze, NOW, width));

/** Whether a pinch from there is anything but the ordinary one. */
const holds = (gaze: Gaze, x: number, width = 390) => zoomFrom(gaze, x, NOW, width) !== zoom;

/** Two fingers open from `apart` to `to`, and their middle goes from `x` to `end`, in 20 moves. */
function pinch(gaze: Gaze, x: number, end: number, apart: number, to: number, width: number, each?: (gaze: Gaze) => void): Gaze {
  const move = zoomFrom(gaze, x, NOW, width);
  const at = (i: number) => ({ x: x + ((end - x) * i) / 20, apart: apart + ((to - apart) * i) / 20 });
  for (let i = 1; i <= 20; i++) {
    // Every frame ends with `limit`, as on the screen.
    gaze = limit(move(gaze, at(i - 1).apart / at(i).apart, at(i - 1).x, at(i).x, NOW, width), NOW, width);
    each?.(gaze);
  }
  return gaze;
}

describe("a pinch that starts near the light", () => {
  test("from all of time, holds it however the fingers land, and shows what follows it", () => {
    for (const width of WIDTHS) {
      for (const x of [15, 28, 36, 45, 60, 75, 90, 98]) {
        for (const drift of [-10, 0, 40, 80]) {
          for (const opens of [1.3, 2, 4]) {
            let gaze = allOfTime(width);
            for (let i = 0; i < 30; i++) {
              // Each pinch lands about where the first did.
              gaze = pinch(gaze, x + (i % 3) * 5 - 5, x + drift, 60, 60 * opens, width);
              const light = lightIn(gaze, width);
              expect(light).toBeGreaterThan(20);
              expect(light).toBeLessThanOrEqual(width / 2 + 1e-6);
            }
            expect(gaze.secPerPx).toBeLessThan(1e6 * YEAR);
            if (drift >= 0) expect(lightIn(gaze, width)).toBeGreaterThan(width * 0.2);
          }
        }
      }
    }
  });

  test("never makes it jump, and rests while the fingers do", () => {
    let last = 28;
    const end = pinch(allOfTime(390), 90, 90, 70, 280, 390, (gaze) => {
      const light = lightIn(gaze, 390);
      expect(light).toBeGreaterThanOrEqual(last - 1e-6);
      // The fingers move 5 px each here.
      expect(light - last).toBeLessThan(20);
      last = light;
    });
    expect(last).toBeGreaterThan(80);
    const held = zoomFrom(end, 90, NOW, 390);
    expect(lightIn(held(end, 1, 90, 90, NOW, 390), 390)).toBeCloseTo(last, 6);
    // As two fingers drag anything else.
    expect(lightIn(held(end, 1, 90, 60, NOW, 390), 390)).toBeCloseTo(last - 30, 6);
  });

  test("goes on down to the closest zoom, and stands still there", () => {
    let gaze = allOfTime(390);
    for (let i = 0; i < 60; i++) gaze = pinch(gaze, 100, 100, 60, 180, 390);
    expect(gaze.secPerPx).toBe(CLOSEST);
    const light = lightIn(gaze, 390);
    expect(light).toBeCloseTo(100, 3);
    expect(lightIn(pinch(gaze, 120, 120, 60, 180, 390), 390)).toBeCloseTo(light, 6);
  });

  test("zooms out as any pinch does", () => {
    const gaze = withLightAt(100, 1e6 * YEAR);
    expect(holds(gaze, 110)).toBe(true);
    expect(zoomFrom(gaze, 110, NOW, 390)(gaze, 1.4, 110, 118, NOW, 390)).toEqual(zoom(gaze, 1.4, 110, 118, NOW, 390));
  });
});

describe("every other pinch is what it was", () => {
  test("the light is not near when it is off the screen, whatever the place and zoom", () => {
    for (const years of [0, 1, 2000, 1e6, 66e6, 4.5e9, 13e9]) {
      for (let secPerPx = CLOSEST; secPerPx < widest(NOW, 390); secPerPx *= 3) {
        const gaze = { offset: moment(Math.round(-years * 365.25), 0), secPerPx };
        const light = lightIn(gaze, 390);
        if (light >= 0) continue;
        for (let x = 0; x <= 390; x += 10) expect(holds(gaze, x)).toBe(false);
      }
    }
  });

  test("from all of time, the Earth, the present, and all between can be zoomed into", () => {
    for (const width of WIDTHS) {
      const gaze = allOfTime(width);
      expect(isWidest(gaze, NOW, width)).toBe(true);
      const earth = placeOf(9.25e9, gaze, width);
      expect(holds(gaze, earth, width)).toBe(false);
      for (let x = earth; x <= width; x += 5) expect(holds(gaze, x, width)).toBe(false);
    }
  });

  test("the first galaxies can be zoomed into once a finger can tell them from the light", () => {
    // The light where a pinch leaves it, and dragged to the edge.
    for (const light of [100, 28]) {
      for (const apart of [45, 60, 120, 250]) {
        const gaze = withLightAt(light, (280e6 * YEAR) / apart);
        const galaxies = placeOf(280e6, gaze, 390);
        expect(holds(gaze, galaxies)).toBe(false);
        expect(placeOf(280e6, pinch(gaze, galaxies, galaxies, 60, 240, 390), 390)).toBeCloseTo(galaxies, 3);
      }
    }
  });

  // The pinch as Alex settled it, written out again so that a change to `zoom` shows here.
  test("what is under the fingers stays under them", () => {
    for (const secPerPx of [CLOSEST * 4, 1 / 60, 3600, YEAR, 1e6 * YEAR]) {
      for (const factor of [0.5, 0.97, 1.03, 2]) {
        const gaze = { offset: moment(-40_000, 0), secPerPx };
        const next = zoom(gaze, factor, 80, 95, NOW, 390);
        expect(next.secPerPx).toBe(secPerPx * factor);
        expect(diffSeconds(next.offset, gaze.offset)).toBeCloseTo((80 - 195) * secPerPx - (95 - 195) * secPerPx * factor, 3);
      }
    }
  });
});
