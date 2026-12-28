import { afterEach, beforeEach, expect, test } from "bun:test";
import { createGestures } from "./gestures";

let seen: string[];
let speeds: { px: number; zoom: number }[];
let dragged: number;
let grabs: number;
let takesHold: boolean;
let hand: ReturnType<typeof createGestures>;

beforeEach(() => {
  seen = [];
  speeds = [];
  dragged = 0;
  grabs = 0;
  takesHold = true;
  hand = createGestures({
    onTouch() {},
    onGrab() { grabs++; },
    onDrag(dx) { dragged += dx; },
    onPinchStart(x) { seen.push(`start ${x}`); },
    onPinch(factor, fromX, toX) { seen.push(`pinch ${factor.toFixed(2)} ${fromX}>${toX}`); },
    onRelease({ pxPerMs, zoomPerMs }) { speeds.push({ px: pxPerMs, zoom: zoomPerMs }); },
    onDoubleTap() { seen.push("double-tap"); },
    onTap(x, y) { seen.push(`tap ${x},${y}`); },
    onHold(x) { seen.push(`hold ${x}`); return takesHold; },
    onHoldMove(x) { seen.push(`slide ${x}`); },
    onHoldEnd() { seen.push("lift"); },
    onHoldCancel() { seen.push("let go"); },
  });
});
afterEach(() => hand.stop());

const tap = (x: number, t: number) => {
  hand.down(1, x, 400, t);
  hand.up(1, t + 60);
};
const flick = (from: number, to: number, t: number, ms = 60) => {
  hand.down(1, from, 400, t);
  for (let i = 1; i <= 4; i++) hand.move(1, from + ((to - from) * i) / 4, 400, t + (ms * i) / 4);
  hand.up(1, t + ms);
};
const settle = () => Bun.sleep(340);

test("one tap is a tap, once no second one follows", async () => {
  tap(100, 0);
  expect(seen).toEqual([]);
  await settle();
  expect(seen).toEqual(["tap 100,400"]);
});

test("two quick taps are a double-tap and nothing else", async () => {
  tap(100, 0);
  tap(110, 200);
  await settle();
  expect(seen).toEqual(["double-tap"]);
});

test("taps far apart, in place or in time, are two taps", async () => {
  tap(100, 0);
  tap(300, 200);
  tap(300, 900);
  await settle();
  expect(seen).toEqual(["tap 100,400", "tap 300,400", "tap 300,400"]);
});

test("two quick swipes are not a double-tap", async () => {
  flick(300, 100, 0);
  flick(300, 100, 150);
  await settle();
  expect(seen).toEqual([]);
  expect(dragged).toBe(-400);
});

test("a finger resting on the glass is not a tap", async () => {
  hand.down(1, 100, 400, 0);
  hand.up(1, 900);
  await settle();
  expect(seen).toEqual([]);
});

test("a drag leaves with its speed, and with none when the finger stops first", () => {
  flick(300, 220, 0, 80);
  expect(speeds[0]).toEqual({ px: -1, zoom: 0 });
  hand.down(1, 300, 400, 1000);
  hand.move(1, 200, 400, 1050);
  hand.up(1, 1400);
  expect(speeds[1].px).toBeCloseTo(0);
});

test("a pinch zooms about the point between the fingers and is never a tap", async () => {
  hand.down(1, 100, 400, 0);
  hand.down(2, 200, 400, 5);
  hand.move(2, 300, 400, 20);
  hand.up(2, 30);
  hand.move(1, 90, 400, 40);
  hand.up(1, 60);
  await settle();
  expect(seen).toEqual(["start 150", "pinch 0.50 150>200"]);
  expect(speeds[0].px).toBe(0);
  expect(speeds[0].zoom).toBeCloseTo(Math.log(0.5) / 80);
});

test("lifting one finger carries on as a drag, with no jump", () => {
  hand.down(1, 100, 400, 0);
  hand.down(2, 200, 400, 5);
  hand.up(1, 30);
  hand.move(2, 230, 400, 400);
  expect(dragged).toBe(30);
  hand.up(2, 410);
  expect(speeds[0].px).toBeCloseTo(30 / 80);
});

test("a touch the system takes away is nothing", async () => {
  hand.down(1, 100, 400, 0);
  hand.cancel(1);
  await settle();
  expect(seen).toEqual([]);
  expect(speeds).toEqual([]);
});

test("a tap never takes hold of the line, and a drag or a pinch does once", () => {
  tap(100, 0);
  tap(100, 150);
  expect(grabs).toBe(0);
  flick(300, 100, 1000);
  expect(grabs).toBe(1);
  hand.down(1, 100, 400, 2000);
  hand.down(2, 200, 400, 2005);
  hand.move(2, 300, 400, 2020);
  hand.up(2, 2030);
  hand.up(1, 2030);
  expect(grabs).toBe(2);
});

test("a finger whose lift was never heard does not spoil the next drag", () => {
  hand.down(1, 100, 400, 0);
  hand.letGo();
  flick(300, 200, 1000);
  expect(dragged).toBe(-100);
  expect(seen).toEqual([]);
});

const HELD = 520;

test("a finger that rests is holding, slides without dragging, and lifts", async () => {
  hand.down(1, 100, 400, 0);
  await Bun.sleep(HELD);
  hand.move(1, 160, 400, 600);
  hand.up(1, 700);
  await settle();
  expect(seen).toEqual(["hold 100", "slide 160", "lift"]);
  expect([dragged, grabs, speeds.length]).toEqual([0, 0, 0]);
});

test("a hold nobody takes leaves the finger free to drag", async () => {
  takesHold = false;
  hand.down(1, 100, 400, 0);
  await Bun.sleep(HELD);
  hand.move(1, 160, 400, 600);
  hand.up(1, 700);
  expect(seen).toEqual(["hold 100"]);
  expect([dragged, grabs]).toEqual([60, 1]);
});

test("a drag, a pinch, a tap, and a lingering second tap never hold", async () => {
  hand.down(1, 100, 400, 0);
  hand.move(1, 130, 400, 100);
  await Bun.sleep(HELD);
  hand.up(1, 600);
  hand.down(1, 100, 400, 1000);
  hand.down(2, 200, 400, 1050);
  await Bun.sleep(HELD);
  hand.up(1, 1600);
  hand.up(2, 1610);
  tap(100, 3000);
  hand.down(1, 100, 400, 3150);
  await Bun.sleep(HELD);
  hand.up(1, 3800);
  await settle();
  expect(seen.filter((what) => /hold|lift/.test(what))).toEqual([]);
});

test("a second finger turns a hold into a pinch, and a lost touch ends it", async () => {
  hand.down(1, 100, 400, 0);
  await Bun.sleep(HELD);
  hand.down(2, 200, 400, 600);
  hand.move(2, 300, 400, 650);
  hand.up(2, 900);
  hand.up(1, 910);
  expect(seen).toEqual(["hold 100", "let go", "start 150", "pinch 0.50 150>200"]);
  seen = [];
  hand.down(1, 100, 400, 2000);
  await Bun.sleep(HELD);
  hand.cancel(1);
  expect(seen).toEqual(["hold 100", "let go"]);
});

test("of three fingers, the two that stay are another pinch", () => {
  hand.down(1, 40, 400, 0);
  hand.down(2, 60, 400, 5);
  hand.down(3, 300, 400, 10);
  hand.up(1, 50);
  expect(seen).toEqual(["start 50", "start 180"]);
});
