// The ruler against the prototype's own. This runs draw() as it stands in index.html on a canvas
// that only writes down what it is told, and compares it with ticks(). Everything Alex tuned must
// match. What differs on purpose is left out by name below. Delete this file with the prototype.

import { beforeAll, describe, expect, test } from "bun:test";
import { daysFromCivil } from "./civil";
import { deviceZone, namedZone } from "./intl-zones";
import { caption } from "./labels";
import { fromUnixMs, moment, toUnixMs } from "./moment";
import { tickReach, ticks } from "./ticks";

const W = 390;
const H = 844;
const YEAR = 31_557_600;
const LA = "America/Los_Angeles";

interface Stroke { x: number; reach: number; opacity: number; bright: boolean; thick: boolean }
interface Label { x: number; text: string; opacity: number; y: number }
type Draw = (centerSec: number, secPerPx: number) => { strokes: Stroke[]; labels: Label[]; caption: string };

let prototype: Draw;

beforeAll(async () => {
  const page = await Bun.file(`${import.meta.dir}/../../../index.html`).text();
  const between = (from: string, to: string) => {
    const start = page.indexOf(from);
    const end = page.indexOf(to, start);
    if (start < 0 || end < 0) throw new Error(`index.html no longer has "${from}" up to "${to}"`);
    return page.slice(start, end);
  };
  const ruler = between("  const MIN = 60, HOUR", "  // --- sound");
  const drawing = between("  function draw(nowSec)", "  // --- interaction ---");
  // The prototype uses the browser's own language. Pin it, so both sides speak the same one.
  const source = (ruler + drawing).replace("Intl.DateTimeFormat(undefined,", 'Intl.DateTimeFormat("en-US",');
  const make = new Function("ctx", "centerTimeEl", "W", "H", "TZ", `
    const DPR = 1, GOLD = "gold", GOLD_BRIGHT = "bright", LABEL = "label";
    ${source}
    return (centerSec, zoom) => { secPerPx = zoom; offset = 0; draw(centerSec); };
  `);

  prototype = (centerSec, secPerPx) => {
    const strokes: Stroke[] = [];
    const labels: Label[] = [];
    let from = { x: 0, y: 0 };
    const ctx = {
      globalAlpha: 1, lineWidth: 1, strokeStyle: "",
      setTransform() {}, clearRect() {}, beginPath() {}, arc() {}, fill() {}, stroke() {},
      createRadialGradient: () => ({ addColorStop() {} }),
      moveTo(x: number, y: number) { from = { x, y }; },
      lineTo(x: number, y: number) {
        if (x !== from.x) return; // the baseline
        strokes.push({
          x, reach: (y - from.y) / 2, opacity: this.globalAlpha,
          bright: this.strokeStyle === "bright", thick: this.lineWidth === 1.8,
        });
      },
      fillText(text: string, x: number, y: number) { labels.push({ x, text, opacity: this.globalAlpha, y }); },
    };
    const captionEl = { textContent: "" };
    // The prototype takes the offset of the real today. Give it the offset of the day it draws.
    const tz = () => -new Date(centerSec * 1000).getTimezoneOffset() * 60;
    make(ctx, captionEl, W, H, tz)(centerSec, secPerPx);
    return { strokes, labels, caption: captionEl.textContent };
  };
});

function inLosAngeles<T>(run: () => T): T {
  const before = process.env.TZ;
  process.env.TZ = LA;
  try {
    return run();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/** Zooms from the prototype's closest to its widest, about 9 to every tenfold. */
const ZOOMS: number[] = [];
for (let zoom = 0.001 / 40; zoom < (3000 * YEAR) / 600; zoom *= 1.29) ZOOMS.push(zoom);

/** Midwinter and midsummer, both far from a clock change, and one century back. */
const CENTERS = ["2026-01-15T20:00:05.123Z", "2026-07-15T03:41:17.500Z", "1926-02-10T09:09:09.009Z"];

// What differs on purpose. Each is left out by name, and only where it applies.

const WEEK = 604_800;
/** Weeks start at local midnight. The prototype started them at midnight UTC. */
const weeksAreLive = (zoom: number) => WEEK / zoom > 7 && WEEK / zoom < 40_000;
/** Ticks go on past millennia. Once one of the new tiers is live, the others rank lower. */
const deepTiersAreLive = (zoom: number) => (10_000 * YEAR) / zoom < 40_000;
/** The clock offset is the one in force at each tick, so past a clock change they part by an hour. */
const clockChangePx = (zoom: number) => (zoom * W > 40 * 86_400 ? 3600 / zoom : 0);
/** Ticks run further past the screen's edge, so labels slide off. Compare what is on the screen. */
const onScreen = ({ x }: { x: number }) => x > 6 && x < W;

/** Where both rulers put a week, in px. */
function weekTicks(centerSec: number, zoom: number): number[] {
  const all: number[] = [];
  const first = Math.floor((centerSec - 200 * zoom) / WEEK) - 1;
  const last = Math.ceil((centerSec + 200 * zoom) / WEEK) + 1;
  for (let week = first; week <= last; week++) {
    const utc = W / 2 + (week * WEEK - centerSec) / zoom;
    all.push(utc, utc + (7 * 3600) / zoom, utc + (8 * 3600) / zoom);
  }
  return all;
}

const byX = (a: { x: number }, b: { x: number }) => a.x - b.x;

describe("the ruler matches the prototype", () => {
  test("every tick and label, over the prototype's whole zoom range", () => {
    let compared = 0;
    inLosAngeles(() => {
      for (const iso of CENTERS) {
        const ms = Date.parse(iso);
        for (const zoom of ZOOMS) {
          const where = `${iso} at ${zoom} s/px`;
          const near = 0.05 + clockChangePx(zoom);
          const theirs = prototype(ms / 1000, zoom);
          const ours = ticks({ center: fromUnixMs(ms), secPerPx: zoom, width: W }, deviceZone, "en-US");

          // A week's own ticks and labels moved, and so did what they crowd out on either side.
          const weekLabels = weeksAreLive(zoom) && WEEK / zoom >= 86 && 86_400 / zoom < 86;
          const weekXs = weeksAreLive(zoom) ? weekTicks(ms / 1000, zoom) : [];
          const clear = ({ x }: { x: number }) => weekXs.every((week) => Math.abs(week - x) > 7);

          const labels = ours.ticks.filter((t) => t.label !== null).filter(onScreen).sort(byX);
          const theirLabels = theirs.labels.filter(onScreen).sort(byX);
          if (!weekLabels) {
            // Date cuts to the millisecond below, so the prototype's finest labels can read 1 ms low.
            const text = (label: string | null) => (zoom < 0.0001 ? "" : label);
            expect([where, ...labels.map((t) => text(t.label))]).toEqual([where, ...theirLabels.map((l) => text(l.text))]);
            labels.forEach((t, i) => expect(Math.abs(t.x - theirLabels[i].x)).toBeLessThan(near));
          }
          if (!deepTiersAreLive(zoom) && labels.length > 0 && theirLabels.length > 0) {
            expect(H / 2 + tickReach(ours.topRank, H) + 24).toBeCloseTo(theirLabels[0].y, 6);
            expect(Math.min(1, labels[0].opacity) * 0.95).toBeCloseTo(theirLabels[0].opacity, 6);
          }

          const strokes = ours.ticks.filter((t) => t.drawn).filter(onScreen).filter(clear).sort(byX);
          const theirStrokes = theirs.strokes.filter(onScreen).filter(clear).sort(byX);
          expect([where, strokes.length]).toEqual([where, theirStrokes.length]);
          strokes.forEach((t, i) => {
            const s = theirStrokes[i];
            expect(Math.abs(t.x - s.x)).toBeLessThan(near);
            expect(t.labelTier).toBe(s.bright);
            if (deepTiersAreLive(zoom)) return;
            expect(tickReach(t.rank, H)).toBeCloseTo(s.reach, 6);
            expect(t.opacity).toBeCloseTo(s.opacity, 6);
            expect(t.rank > 0.7).toBe(s.thick);
          });
          compared += strokes.length;
        }
      }
    });
    expect(compared).toBeGreaterThan(5000);
  });

  test("the caption", () => {
    inLosAngeles(() => {
      for (const iso of CENTERS) {
        for (const zoom of ZOOMS) {
          const ms = Date.parse(iso);
          expect(caption(fromUnixMs(ms), zoom, deviceZone, "en-US")).toBe(prototype(ms / 1000, zoom).caption);
        }
      }
    });
  });
});

describe("where they part, the prototype was wrong", () => {
  test("its BC ticks stood a year off the round label", () => {
    inLosAngeles(() => {
      const center = moment(daysFromCivil(-1000, 1, 1), 0);
      const theirs = prototype(toUnixMs(center) / 1000, YEAR).labels.map((l) => l.text);
      expect(theirs).toContain("1001 BC");
      const ours = ticks({ center, secPerPx: YEAR, width: W }, namedZone(LA)!, "en-US").ticks;
      expect(ours.map((t) => t.label)).toContain("1000 BC");
    });
  });

  test("its weeks began at midnight UTC", () => {
    inLosAngeles(() => {
      const ms = Date.parse(CENTERS[0]);
      const theirs = prototype(ms / 1000, 5000).labels;
      expect(theirs.map((l) => l.text)).toContain("Jan 14");
      const ours = ticks({ center: fromUnixMs(ms), secPerPx: 5000, width: W }, deviceZone, "en-US").ticks;
      expect(ours.map((t) => t.label)).toContain("Jan 15");
    });
  });
});
