import { expect, test } from "bun:test";
import { jewel } from "./clicks";

/** Where its strength lies, in hertz. */
function pitch(samples: Float32Array): number {
  let [all, at] = [0, 0];
  for (let hz = 500; hz < 23_000; hz += 100) {
    let [a, b] = [0, 0];
    samples.forEach((x, i) => {
      const w = (2 * Math.PI * hz * i) / 48_000;
      a += x * Math.cos(w);
      b += x * Math.sin(w);
    });
    all += a * a + b * b;
    at += hz * (a * a + b * b);
  }
  return at / all;
}
const strength = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0));

test("a finer ring clicks higher, as loud as the others, and is over at once", () => {
  const all = [-4, -2, 0, 2, 4].map(jewel);
  const heights = all.map(pitch);
  for (let i = 1; i < 5; i++) expect(heights[i]).toBeGreaterThan(heights[i - 1] * 1.08);
  for (const one of all) {
    expect(strength(one) / strength(all[2])).toBeCloseTo(1, 5);
    expect(Math.max(...one.map(Math.abs))).toBeLessThan(0.1);
    expect(Math.max(...one.slice(960).map(Math.abs))).toBeLessThan(0.0001);
  }
});
