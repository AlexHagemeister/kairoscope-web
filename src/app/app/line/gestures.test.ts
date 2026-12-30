import { afterEach, beforeEach, expect, test } from "bun:test";
import { createGestures } from "./gestures";

let seen: string[];
let speeds: { px: number; zoom: number }[];
let dragged: number;
let slidBy: number;
let grabs: number;
let takesHold: boolean;
/** Where a finger came down that may be tapping, and null for one that cannot. */
let places: (number | null)[];
let lifts: number;
/** The first taps, as they are told at once. */
let firsts: number[];
/** Whether a tap begins something, and whether that is still as it was. */
let begins: boolean;
let isUntouched: boolean;
let hand: ReturnType<typeof createGestures>;

beforeEach(() => {
  seen = [];
  speeds = [];
  dragged = 0;
  slidBy = 0;
  grabs = 0;
  takesHold = true;
  places = [];
  lifts = 0;
  firsts = [];
  begins = false;
  isUntouched = true;
  hand = createGestures({
    onTouch(at) { places.push(at && at.x); },
    onLift() { lifts++; },
    onFirstTap(x) { firsts.push(x); return begins; },
    onAlone() { seen.push("alone"); },
    onSettled() { seen.push("settled"); },
    mayTakeBack: () => isUntouched,
    onTakenBack() { seen.push("taken back"); },
    onGrab() { grabs++; },
    onDrag(dx) { dragged += dx; },
    onSlideStart(turned) { seen.push(turned ? "turn" : "slide up or down"); },
    onSlide(by) { slidBy += by; },
    onSlideUndone(dx) { seen.push(`travel ${dx}`); dragged = dx; },
    onTaken() { seen.push("taken"); },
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
  expect(seen).toEqual(["taken"]);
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
  expect(seen).toEqual(["hold 100", "let go", "taken"]);
});

test("of three fingers, the two that stay are another pinch", () => {
  hand.down(1, 40, 400, 0);
  hand.down(2, 60, 400, 5);
  hand.down(3, 300, 400, 10);
  hand.up(1, 50);
  expect(seen).toEqual(["start 50", "start 180"]);
});

/** One finger goes there from where it is, evenly, telling of it every 10 ms. */
function go(from: [number, number], to: [number, number], t: number, ms: number) {
  const n = ms / 10;
  for (let i = 1; i <= n; i++) {
    hand.move(1, from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n, t + i * 10);
  }
}

test("a finger sliding up zooms one way and down the other, and leaves with its speed", async () => {
  hand.down(1, 300, 600, 0);
  go([300, 600], [290, 400], 0, 200);
  hand.up(1, 200);
  expect(seen).toEqual(["slide up or down"]);
  expect(slidBy).toBeGreaterThan(1);
  expect(speeds[0].px).toBe(0);
  expect(speeds[0].zoom).toBeGreaterThan(0);
  const up = slidBy;
  hand.down(1, 290, 400, 1000);
  go([290, 400], [300, 600], 1000, 200);
  hand.up(1, 1200);
  expect(slidBy - up).toBeCloseTo(-up, 6);
  expect(speeds[1].zoom).toBeLessThan(0);
  await settle();
  expect(seen).toEqual(["slide up or down", "slide up or down"]);
  expect(grabs).toBe(2);
});

test("a slide that stops first does not glide", () => {
  hand.down(1, 300, 600, 0);
  go([300, 600], [300, 400], 0, 200);
  hand.up(1, 400);
  expect(speeds).toEqual([{ px: 0, zoom: 0 }]);
});

test("two quick slides are not a double-tap, and a slide never holds", async () => {
  for (const t of [0, 150]) {
    hand.down(1, 300, 600, t);
    go([300, 600], [300, 500], t, 60);
    if (t === 0) hand.up(1, 60);
  }
  await Bun.sleep(HELD);
  hand.up(1, 900);
  await settle();
  expect(seen).toEqual(["slide up or down", "slide up or down"]);
});

test("a finger that holds can slide up or down without zooming", async () => {
  hand.down(1, 100, 400, 0);
  await Bun.sleep(HELD);
  go([100, 400], [100, 200], 600, 200);
  hand.up(1, 900);
  expect(seen).not.toContain("slide up or down");
  expect(slidBy).toBe(0);
});

test("a second finger turns a slide into a pinch, and the finger that stays only drags", () => {
  hand.down(1, 300, 600, 0);
  go([300, 600], [300, 500], 0, 100);
  const before = slidBy;
  hand.down(2, 100, 500, 110);
  hand.move(2, 200, 500, 150);
  hand.up(2, 160);
  hand.move(1, 310, 300, 400);
  hand.up(1, 410);
  expect(seen).toEqual(["slide up or down", "start 200", "pinch 2.00 200>250"]);
  expect(slidBy).toBe(before);
  expect(speeds).toEqual([{ px: 10 / 80, zoom: 0 }]);
});

test("a finger that stops can go on the other way, and glides only that way", () => {
  hand.down(1, 300, 600, 0);
  go([300, 600], [300, 450], 0, 150);
  go([300, 450], [180, 450], 400, 120);
  hand.up(1, 520);
  expect(dragged).toBeLessThan(-80);
  expect(speeds[0].zoom).toBe(0);
  expect(speeds[0].px).toBeLessThan(-0.9);
  hand.down(1, 100, 600, 1000);
  go([100, 600], [200, 600], 1000, 100);
  go([200, 600], [200, 450], 1400, 150);
  expect(seen).toEqual(["slide up or down", "turn"]);
});

test("where the phone has gestures of its own, a finger only drags", () => {
  hand.down(1, 200, 835, 0, false);
  go([200, 835], [205, 500], 0, 200);
  expect(seen).toEqual([]);
  expect(dragged).toBeCloseTo(5);
});

test("a slide that is taken away says so once, and one that has ended does not", () => {
  hand.down(1, 300, 600, 0);
  go([300, 600], [300, 500], 0, 100);
  hand.takenAway();
  hand.takenAway();
  expect(seen).toEqual(["slide up or down", "taken"]);
  hand.down(1, 300, 600, 1000);
  go([300, 600], [300, 500], 1000, 100);
  hand.up(1, 1100);
  hand.takenAway();
  expect(seen).toEqual(["slide up or down", "taken", "slide up or down"]);
  expect(speeds).toHaveLength(1);
});

test("a drag moves the line from the first px, however long it takes to tell", () => {
  hand.down(1, 300, 600, 0);
  hand.move(1, 297, 602, 10);
  expect(dragged).toBe(-3);
  hand.move(1, 286, 606, 20);
  expect(dragged).toBe(-14);
});

test("an arc that sets out steeply is given its whole way as travel, and glides as travel", () => {
  const at = (lean: number): [number, number] => [390 - 280 * Math.sin((lean * Math.PI) / 180), 844 - 280 * Math.cos((lean * Math.PI) / 180)];
  hand.down(1, ...at(60), 0);
  for (let i = 1; i <= 24; i++) hand.move(1, ...at(60 - i * 2), i * 10);
  hand.up(1, 240);
  expect(seen[0]).toBe("slide up or down");
  expect(seen[1]).toStartWith("travel ");
  expect(seen).toHaveLength(2);
  expect(dragged).toBeCloseTo(at(12)[0] - at(60)[0], 6);
  expect(speeds[0].zoom).toBe(0);
  expect(speeds[0].px).toBeGreaterThan(0.5);
});

test("a touch on a control slides the line, and leaves taps and holds to the control", async () => {
  hand.down(1, 200, 780, 0, true, true);
  hand.up(1, 60);
  hand.down(1, 200, 780, 200, true, true);
  hand.up(1, 260);
  hand.down(1, 200, 780, 1000, true, true);
  await Bun.sleep(HELD);
  hand.up(1, 1600);
  await settle();
  expect(seen).toEqual([]);
  hand.down(1, 200, 780, 3000, true, true);
  go([200, 780], [200, 600], 3000, 150);
  hand.up(1, 3150);
  expect(seen).toEqual(["slide up or down"]);
});

// --- a tap that is answered at once, on the line ---

test("a tap is told at the lift, and that it stands alone once no second one follows", async () => {
  hand.down(1, 100, 400, 0);
  expect([places, firsts, lifts]).toEqual([[100], [], 0]);
  hand.up(1, 60);
  expect([firsts, lifts, seen]).toEqual([[100], 1, []]);
  await settle();
  expect(seen).toEqual(["tap 100,400"]);
});

test("the second tap of two points at nothing, whenever it comes in time", () => {
  for (const [i, apart] of [60, 120, 200, 290, 300].entries()) {
    const at = i * 10_000;
    tap(100, at);
    tap(120, at + 60 + apart);
  }
  expect(seen).toEqual(Array(5).fill("double-tap"));
  expect(places).toEqual(Array(5).fill([100, null]).flat());
  expect(firsts).toEqual(Array(5).fill(100));
});

test("a second tap too far away or too late is a tap of its own, and the first one stays", () => {
  tap(100, 0);
  tap(141, 200);
  expect(seen).toEqual(["tap 100,400"]);
  tap(141, 561);
  expect(seen).toEqual(["tap 100,400", "tap 141,400"]);
  expect(places).toEqual([100, 141, 141]);
  expect(firsts).toEqual([100, 141, 141]);
});

test("a second tap that lingers is still one, and one that goes off leaves the first", async () => {
  tap(100, 0);
  hand.down(1, 100, 400, 200);
  await settle();
  expect(seen).toEqual([]);
  hand.up(1, 640);
  expect(seen).toEqual(["double-tap"]);
  tap(100, 5000);
  hand.down(1, 100, 400, 5200);
  hand.move(1, 160, 400, 5220);
  expect(seen).toEqual(["double-tap", "tap 100,400"]);
});

test("what is no tap is over once the last finger lifts, and tells of none", async () => {
  flick(100, 200, 0);
  hand.down(1, 100, 400, 1000);
  hand.down(2, 200, 400, 1010);
  hand.up(1, 1050);
  expect(lifts).toBe(1);
  hand.up(2, 1060);
  hand.down(1, 100, 400, 2000);
  hand.cancel(1);
  hand.down(1, 100, 400, 3000);
  hand.takenAway();
  // The timer of a hold may come late.
  hand.down(1, 100, 400, 4000);
  hand.up(1, 4600);
  hand.down(1, 100, 400, 5000, true, true);
  hand.up(1, 5050);
  expect(firsts).toEqual([]);
  expect(lifts).toBe(6);
  expect(places).toEqual([100, 100, null, 100, 100, 100, null]);
  await settle();
  expect(seen.filter((one) => one.startsWith("tap"))).toEqual([]);
});

test("a finger that holds tells of no tap", async () => {
  hand.down(1, 100, 400, 0);
  await Bun.sleep(540);
  hand.up(1, 560);
  expect(seen).toEqual(["hold 100", "lift"]);
  expect([firsts, lifts]).toEqual([[], 1]);
});

test("a third tap right after a double-tap means nothing, nor a fourth, and a later one is a tap", async () => {
  for (const at of [0, 150, 300, 450]) tap(100, at);
  await settle();
  expect(seen).toEqual(["double-tap"]);
  expect(firsts).toEqual([100]);
  expect(places).toEqual([100, null, null, null]);
  tap(100, 1000);
  await settle();
  expect(seen).toEqual(["double-tap", "tap 100,400"]);
  // Beside it, it is one too.
  tap(100, 2000);
  tap(100, 2150);
  tap(200, 2300);
  expect(firsts).toEqual([100, 100, 100, 200]);
});

test("the page hidden under a second tap leaves the first one standing", () => {
  tap(100, 0);
  hand.down(1, 100, 400, 200);
  hand.takenAway();
  expect(seen).toEqual(["taken", "tap 100,400"]);
});

// --- a tap that began something ---

/** Ms after the tap that began it. The events say the same time as the clock. */
async function begin(...after: number[]) {
  begins = true;
  const since = performance.now();
  hand.down(1, 100, 400, -60);
  hand.up(1, 0);
  return async (then: (t: number) => void) => {
    await Bun.sleep(after.shift()! - (performance.now() - since));
    then(performance.now() - since);
  };
}

test("it stands alone after 300 ms, and may be touched after 700", async () => {
  const at = await begin(290, 320, 680, 720);
  await at(() => expect(seen).toEqual([]));
  await at(() => expect(seen).toEqual(["alone"]));
  await at(() => expect(seen).toEqual(["alone"]));
  await at(() => expect(seen).toEqual(["alone", "settled"]));
});

test.each([7, 60, 200, 280, 330, 450, 560, 650])("a second tap near it after %i ms takes it back, and nothing comes after", async (ms) => {
  const at = await begin(ms, 760);
  await at((t) => tap(130, t));
  await at(() => expect(seen.filter((one) => one !== "alone")).toEqual(["taken back"]));
  expect(seen.length).toBe(ms < 300 ? 1 : 2);
  expect(firsts).toEqual([100]);
});

test.each([7, 200, 330, 650])("a tap beside it after %i ms does nothing, and neither does a third", async (ms) => {
  const at = await begin(ms, 760);
  await at((t) => {
    tap(141, t);
    tap(300, t + 100);
  });
  await at(() => expect(seen).toEqual(["alone", "settled"]));
  expect([firsts, places]).toEqual([[100], [100]]);
});

test("once something was said there, a second tap does nothing", async () => {
  isUntouched = false;
  const at = await begin(200, 760);
  await at((t) => tap(100, t));
  await at(() => expect(seen).toEqual(["alone", "settled"]));
});

test("a drag, a slide, a pinch, and a hold in that time do nothing", async () => {
  const at = await begin(20, 760);
  await at((t) => {
    flick(100, 250, t);
    flick(300, 100, t + 70);
    hand.down(1, 300, 600, t + 150);
    go([300, 600], [300, 400], t + 150, 100);
    hand.up(1, t + 250);
    hand.down(1, 100, 400, t + 260);
    hand.down(2, 200, 400, t + 270);
    hand.move(2, 300, 400, t + 280);
    hand.up(2, t + 290);
    hand.up(1, t + 300);
    hand.down(1, 300, 400, t + 310);
  });
  await at((t) => hand.up(1, t));
  expect(seen).toEqual(["alone", "settled"]);
  expect([dragged, slidBy, grabs, speeds.length]).toEqual([0, 0, 0, 0]);
});

test("a finger that comes down in time and lifts late is still the second tap", async () => {
  const at = await begin(690, 780);
  await at((t) => hand.down(1, 110, 400, t));
  await at((t) => {
    // It may be on its way back, so it is not there to be touched yet.
    expect(seen).toEqual(["alone"]);
    hand.up(1, t);
  });
  expect(seen).toEqual(["alone", "taken back"]);
});

test("and beside it, it is still nothing", async () => {
  const at = await begin(690, 780);
  await at((t) => hand.down(1, 300, 400, t));
  await at((t) => {
    expect(seen).toEqual(["alone"]);
    hand.up(1, t);
  });
  expect(seen).toEqual(["alone", "settled"]);
  expect(hand.isQuiet()).toBe(true);
});

test("a finger that is taken away, or lost, or the page hidden, never leaves it dead", async () => {
  for (const [i, end] of [() => hand.cancel(1), () => hand.letGo(), () => hand.takenAway()].entries()) {
    seen = [];
    const at = await begin(200, 760);
    await at((t) => {
      hand.down(1, 100, 400, t);
      if (i > 0) end();
    });
    await at(() => {
      if (i === 0) end();
      expect(seen).toEqual(["alone", "settled"]);
    });
  }
});

test("a third tap after one that was taken back begins nothing", async () => {
  const at = await begin(100, 250, 700);
  await at((t) => tap(100, t));
  await at((t) => tap(100, t));
  await at(() => expect(seen).toEqual(["taken back"]));
  expect(firsts).toEqual([100]);
  hand.down(1, 100, 400, 5000);
  expect(hand.isQuiet()).toBe(false);
});
