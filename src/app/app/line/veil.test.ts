import { expect, test } from "bun:test";
import { BIG_BANG, caption, fromUnixMs, UTC } from "@/core/time";
import { CLOSEST, HOME, limit, viewOf, widest, xOf } from "@/core/view";
import { captionZoom, hazeAt, strengthAt, veilOf } from "./veil";

const NOW = fromUnixMs(Date.parse("2026-12-27T20:00:00Z"));
const W = 390;
const atTheStart = (secPerPx: number) =>
  viewOf(limit({ offset: { day: -9e12, sec: 0 }, secPerPx }, NOW, W), NOW, W);

test("the line is gone at the Big Bang and whole at the dot, in the widest view", () => {
  const view = viewOf({ ...HOME, secPerPx: widest(NOW, W) }, NOW, W);
  expect(strengthAt(xOf(BIG_BANG, view), veilOf(view))).toBe(0);
  expect(strengthAt(xOf(NOW, view), veilOf(view))).toBe(1);
});

test("the present is never veiled or hazed, at any other zoom", () => {
  const view = viewOf(HOME, NOW, W);
  expect(strengthAt(0, veilOf(view))).toBe(1);
  expect(hazeAt(view, 844)).toBeNull();
});

test("zooming in on the start of time finds no edge, and claims no day or hour", () => {
  for (const zoom of [CLOSEST, 1, 86_400, 31_557_600]) {
    const view = atTheStart(zoom);
    for (const x of [0, W / 2, W]) expect(strengthAt(x, veilOf(view))).toBe(0);
    expect(hazeAt(view, 844)?.x).toBeCloseTo(W / 2);
    expect(caption(view.center, captionZoom(view), UTC, "en-US")).toBe("13.787 billion years ago");
  }
});
