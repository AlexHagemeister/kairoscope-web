// How the disc looks: one disc of brushed metal in nested rings, turning about a point below the
// screen, or beyond its right side when the phone is held sideways. It draws and knows no answer.

import { engraved, isBlank, isLit, markAt, RINGS, type Disc, type Engraved, type Grain, type Stand } from "@/core/when";
import { markUnder, ringOf, type Gears } from "./gears";

type Cut = Exclude<Grain, "minute">;
const CUTS: readonly Cut[] = RINGS.flat();
const INK = { bright: "#ffdf98", gold: "#c4a566", quiet: "#8f7c52" };
/** How wide each ring wants to be, from the rim inward. They shrink together where there is less room. */
const WANTS = { up: [46, 46, 66, 48, 64], side: [60, 54, 104, 50, 106] };
const MARGIN = 14;
/** How far it fades along the rings, and at the innermost one. */
const SOFT = 64;
const FOOT = 9;

interface Setting { v: number; size: number; minor?: number; small?: number; arc?: number; tick?: number }
/** Where the words stand across the rim, their size, and how many small ticks lie between marks. */
const SET: Record<"up" | "side", Record<Cut, Setting>> = {
  up: {
    far: { v: 27, size: 19, minor: 10, small: 39 }, year: { v: 27, size: 19, minor: 12, small: 39 }, season: { v: 15, size: 18, arc: 30 }, month: { v: 49, size: 16, minor: 4, tick: 30 },
    day: { v: 25, size: 19, minor: 4, small: 40 }, part: { v: 15, size: 18, arc: 30 }, hour: { v: 49, size: 14, minor: 2, tick: 30 },
  },
  side: {
    far: { v: 36, size: 17, minor: 10 }, year: { v: 33, size: 17, minor: 12 }, season: { v: 31, size: 17, arc: 63 }, month: { v: 87, size: 15, minor: 4, tick: 63 },
    day: { v: 19, size: 17, minor: 4, small: 41 }, part: { v: 37, size: 17, arc: 73 }, hour: { v: 93, size: 14, minor: 2, tick: 73 },
  },
};
interface Ring { R: number; h: number; mid: number; most: number }
interface Stamp { image: HTMLCanvasElement; w: number; h: number }

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const x = clamp((v - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};

export interface Shown {
  disc: Disc;
  gears: Gears;
  at: Stand["at"];
  stand: Stand;
  px(ring: number): number;
  leads(ring: number): boolean;
}

export function createFaces(canvas: HTMLCanvasElement, fonts: { words: string; plain: string }, isCalm: () => boolean) {
  const g = canvas.getContext("2d")!;
  let dpr = 1;
  let [W, H] = [0, 0];
  let isSide = false;
  let [cx, cy] = [0, 0];
  let rings: Ring[] = [];
  let sets = SET.up;
  let scale = 1;
  /** What stays still: the metal under the engraving, the shade over it, and how much of both is there toward the edges. */
  let under: HTMLCanvasElement | null = null;
  let over: HTMLCanvasElement | null = null;
  let there: HTMLCanvasElement | null = null;
  const stamps = new Map<string, Stamp>();
  let texts = new Map<string, Engraved>();
  let of: Disc | null = null;
  /** How lit each engraving is as it eases, and each mark that stands or stood at the index. */
  const lit = Object.fromEntries(CUTS.map((grain) => [grain, 0])) as Record<Cut, number>;
  const glows = Object.fromEntries(CUTS.map((grain) => [grain, new Map<number, number>()])) as Record<Cut, Map<number, number>>;
  let blank = 0;
  let isFirst = true;
  const seen = [0, 0, 0, 0, 0];
  const whirls = [0, 0, 0, 0, 0];

  function stamp(text: string, font: string, size: number, color: string): Stamp {
    const key = color + font + text;
    const known = stamps.get(key);
    if (known) return known;
    if (stamps.size > 1200) stamps.clear();
    const image = document.createElement("canvas");
    const c = image.getContext("2d")!;
    c.font = font;
    const [w, h] = [Math.ceil(c.measureText(text).width) + 6, Math.ceil(size * 1.5)];
    [image.width, image.height] = [w * dpr, h * dpr];
    c.scale(dpr, dpr);
    Object.assign(c, { font, fillStyle: color, textAlign: "center", textBaseline: "alphabetic" });
    c.fillText(text, w / 2, h / 2 + size * 0.35);
    const made = { image, w, h };
    stamps.set(key, made);
    return made;
  }
  function textOf(disc: Disc, grain: Cut, i: number): Engraved {
    const key = grain + i;
    let text = texts.get(key);
    if (!text) {
      if (texts.size > 3000) texts = new Map();
      texts.set(key, (text = engraved(disc, grain, i)));
    }
    return text;
  }

  /** `s` is px along the rim from the index, `v` px across it from outside. Gives the place, and how far it is turned. */
  function spot(ring: number, s: number, v: number): [number, number, number] {
    const { mid, R } = rings[ring];
    const [t, d] = [s / mid, R - v];
    return isSide ? [cx - d * Math.cos(t), cy + d * Math.sin(t), -t] : [cx + d * Math.sin(t), cy - d * Math.cos(t), t];
  }
  function arc(ring: number, s1: number, s2: number, v: number) {
    const { mid, R } = rings[ring];
    const [a, b] = [s1 / mid, s2 / mid];
    const [x, y] = spot(ring, s1, v);
    g.moveTo(x, y);
    if (isSide) g.arc(cx, cy, R - v, Math.PI - a, Math.PI - b, true);
    else g.arc(cx, cy, R - v, a - Math.PI / 2, b - Math.PI / 2);
  }
  /** Where a ring with two engravings is parted. */
  const split = (ring: number) => (isSide ? (ring === 2 ? 0.6 : 0.7) : 0.46);

  function layer(paint: (c: CanvasRenderingContext2D) => void) {
    const image = document.createElement("canvas");
    [image.width, image.height] = [canvas.width, canvas.height];
    const c = image.getContext("2d")!;
    c.scale(dpr, dpr);
    paint(c);
    return image;
  }
  function metal(c: CanvasRenderingContext2D) {
    const circle = (r: number) => { c.beginPath(); c.arc(cx, cy, r, 0, 7); };
    // Brushed outward from the middle, so the light stands on it as a soft ray and stays while it turns.
    const sun = c.createConicGradient(isSide ? 0 : -1.5 * Math.PI, cx, cy);
    for (let i = 0; i <= 80; i++) {
      const t = (i / 80 - 0.5) * 2 * Math.PI;
      const l = Math.exp(-((t / 0.2) ** 2)) + 0.22 * Math.exp(-(((Math.abs(t) - 0.52) / 0.1) ** 2));
      sun.addColorStop(i / 80, `rgb(${8 + 27 * l},${6.5 + 21 * l},${4.5 + 12 * l})`);
    }
    c.fillStyle = sun;
    const { R } = rings[0];
    circle(R + 8);
    c.fill();
    c.strokeStyle = "rgba(232,197,106,.22)";
    c.lineWidth = 0.8;
    for (const e of [2, 8]) { circle(R + e); c.stroke(); }
    for (const { R, h } of rings) { // each lies a step lower than the one outside it
      c.strokeStyle = "rgba(0,0,0,.85)"; c.lineWidth = 2; circle(R - h); c.stroke();
      c.strokeStyle = "rgba(232,197,106,.13)"; c.lineWidth = 0.8; circle(R - h + 1.4); c.stroke();
    }
    const last = rings[4];
    c.fillStyle = "#050403";
    circle(last.R - last.h - 1);
    c.fill();
  }
  function shade(c: CanvasRenderingContext2D) {
    const across = isSide ? c.createLinearGradient(0, 0, 0, H) : c.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= 16; i++) across.addColorStop(i / 16, `rgba(4,3,2,${0.9 * smooth(0.34, 1.04, Math.abs(i / 8 - 1))})`);
    c.fillStyle = across;
    c.fillRect(0, 0, W, H);
  }
  /** Nothing frames the disc. It goes into the dark where the screen has no more room for it. */
  function fade(c: CanvasRenderingContext2D) {
    const into = (g: CanvasGradient, near: number, far: number) => {
      for (let i = 0; i <= 8; i++) {
        if (near) g.addColorStop((i / 8) * near, `rgba(0,0,0,${smooth(0, 1, i / 8)})`);
        g.addColorStop(1 - (i / 8) * far, `rgba(0,0,0,${smooth(0, 1, i / 8)})`);
      }
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    };
    into(c.createLinearGradient(0, 0, W, 0), isSide ? 0 : SOFT / W, (isSide ? FOOT : SOFT) / W);
    c.globalCompositeOperation = "destination-in";
    into(c.createLinearGradient(0, 0, 0, H), isSide ? SOFT / H : 0, (isSide ? SOFT : FOOT) / H);
  }

  function put({ image, w, h }: Stamp, ring: number, at: number, v: number, alpha: number, run: number, copies: number) {
    if (alpha < 0.012) return;
    g.globalAlpha = Math.min(1, (alpha / copies) * (copies > 1 ? 1.35 : 1));
    for (let k = 0; k < copies; k++) {
      const [x, y, t] = spot(ring, at + (copies > 1 ? (k / (copies - 1) - 0.5) * run : 0), v);
      const [c, n] = [Math.cos(t) * dpr, Math.sin(t) * dpr];
      g.setTransform(c, n, -n, c, x * dpr, y * dpr);
      g.drawImage(image, -w / 2, -h / 2, w, h);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function ticks(ring: number, list: number[], v1: number, v2: number, alpha: number, thick: number, run = 0) {
    const copies = clamp(Math.ceil(run / 2), 1, 7);
    Object.assign(g, { strokeStyle: INK.gold, lineCap: "butt", lineWidth: thick, globalAlpha: alpha / copies });
    for (let k = 0; k < copies; k++) {
      g.beginPath();
      for (const s of list) {
        const off = copies > 1 ? (k / (copies - 1) - 0.5) * run : 0;
        const [a, b] = spot(ring, s + off, v1);
        const [c, d] = spot(ring, s + off, v2);
        g.moveTo(a, b);
        g.lineTo(c, d);
      }
      g.stroke();
    }
  }

  function drawRing(ring: number, { disc, gears, leads }: Shown, p: number, moved: number, strength: number, seconds: number) {
    const { most } = rings[ring];
    // Turned faster than the eye can follow, the engraving runs together. The eye goes along with the one in hand.
    const isLed = leads(ring);
    const run = (isLed ? clamp(moved - 26, 0, 400) : Math.min(moved, 400)) * 0.55;
    const copies = clamp(Math.ceil(run / 1.8), 1, 11);
    const blurs = isLed ? smooth(70, 260, moved) * 0.75 : smooth(9, 44, moved);
    const whirl = (whirls[ring] = blurs > whirls[ring] ? blurs : whirls[ring] + (blurs - whirls[ring]) * (1 - Math.exp(-seconds / 0.14)));
    const now = gears.now[ring] - p;
    for (const grain of RINGS[ring] as readonly Cut[]) {
      const o = sets[grain];
      const on = lit[grain];
      const mid = strength * (1 - whirl);
      const first = markUnder(disc, gears, grain, p - most);
      const last = markUnder(disc, gears, grain, Math.min(p + most, gears.now[ring] - 0.01));
      const [tall, short]: number[][] = [[], []];
      if (mid > 0.01) for (let i = first; i <= last; i++) {
        const [begins, ends] = gears.edges(grain, i);
        const [a, whole] = [begins - p, ends - p];
        const b = Math.min(whole, now);
        const near = glows[grain].get(i) ?? 0;
        const w = whole - a;
        const { text, small, quiet } = textOf(disc, grain, i);
        const isDeep = small !== undefined && grain !== "day";
        if (o.arc) {
          const gap = Math.min(3, w / 6);
          if (b - a > 2 * gap) {
            Object.assign(g, { globalAlpha: mid * (0.34 + 0.12 * on + 0.54 * on * near), strokeStyle: on * near > 0.3 ? INK.bright : INK.gold, lineWidth: 1 + 0.9 * on * near });
            g.beginPath();
            arc(ring, a + gap, b - gap, o.arc);
            g.stroke();
          }
        } else {
          tall.push(a);
          if (i === last && whole <= now + 0.5) tall.push(whole);
          const count = isDeep ? (grain === "far" ? 1 : 5) : o.minor!;
          if (moved < 8 && w / count > 3.4) for (let k = 1; k < count; k++) if (a + (w * k) / count < now) short.push(a + (w * k) / count);
          if (on * near > 0.02) { // the stretch that is said, along the ticks
            Object.assign(g, { globalAlpha: mid * on * near * 0.9, strokeStyle: INK.bright, lineWidth: 1.6 });
            g.beginPath();
            arc(ring, a, b, (o.tick ?? 0) + 1);
            g.stroke();
          }
        }
        // On the closest marks only some are named, and they make way for the one that is said.
        let room = quiet ? near : 1;
        if (!quiet && w < 36) for (const beside of [i - 2, i - 1, i + 1, i + 2]) {
          const glow = glows[grain].get(beside) ?? 0;
          if (glow > 0 && textOf(disc, grain, beside).quiet) room = Math.min(room, 1 - glow);
        }
        if (room < 0.02) continue;
        const ink = on > 0.5 ? (near > 0.02 ? "bright" : "gold") : "quiet";
        const word = stamp(text, o.arc ? `italic 500 ${o.size}px ${fonts.words}` : `300 ${o.size}px ${fonts.plain}`, o.size, INK[ink]);
        const long = (isSide ? word.h * 0.7 : word.w - 6) / 2 + 3;
        // The mark that holds the present is engraved as far as time has come.
        const at = b < whole ? Math.min((a + b) / 2 + Math.max(0, long - (b - a) / 2), (a + whole) / 2) : (a + whole) / 2;
        // Only what stands near the index asks to be read, most of all where nothing is said yet.
        const aside = 1 - (0.62 - 0.3 * on) * smooth(0.16, 0.72, Math.abs(at) / most);
        const alpha = room * aside * mid * (0.52 + near * 0.48 * on);
        put(word, ring, at, isDeep && !isSide ? o.v - 4 : o.v, alpha, run, copies);
        if (small && moved < 14 && (grain === "day" || w >= (isSide ? 28 : 38) || near > 0.5)) {
          const size = isSide ? 11 : Math.max(9, 10.5 * scale);
          put(stamp(small, `300 ${size}px ${fonts.plain}`, size, INK[on > 0.5 ? "gold" : "quiet"]), ring, isDeep && isSide ? at + 14 : at, o.small && !(isDeep && isSide) ? o.small : o.v, alpha * 0.72, 0, 1);
        }
      }
      if (!o.arc && mid > 0.01) {
        const v = o.tick ?? 0;
        ticks(ring, tall, v, v + (v ? 7 : 9) * scale, mid * (0.55 + 0.2 * on), 1.1, run);
        ticks(ring, short, v, v + 4.5 * scale, mid * 0.36, 0.8, run);
      }
      if (whirl > 0.02 && strength > 0.02) {
        Object.assign(g, { strokeStyle: INK.gold, lineCap: "butt", globalAlpha: 0.02 * whirl * strength });
        for (const [v, thick] of o.arc ? [[o.v, o.size * 0.5], [o.arc, 1.5]] : [[o.v, o.size * 0.7], [(o.tick ?? 0) + 4, 8]]) for (let n = 0; n < 5; n++) {
          g.lineWidth = thick * (0.35 + n * 0.28);
          g.beginPath();
          arc(ring, -most, most, v);
          g.stroke();
        }
      }
    }
    if (ring === 0) { // the milled edge a thumb would turn it by
      const list: number[] = [];
      for (let s = -most + (((most - p) % 4) + 4) % 4; s < most; s += 4) list.push(s);
      const still = 1 - smooth(1.2, 6, moved);
      if (still > 0.02) ticks(0, list, -7, -2.5, 0.42 * still, 0.9);
      Object.assign(g, { globalAlpha: 0.13, lineWidth: 4.5, strokeStyle: INK.gold });
      g.beginPath();
      arc(0, -most, most, -4.75);
      g.stroke();
    }
    if (now < most && strength > 0.02) { // the present is on it too, and stays there when it turns
      const finest = sets[(RINGS[ring] as readonly Cut[]).at(-1)!];
      const [x, y] = spot(ring, now, finest.tick ?? 4.5);
      Object.assign(g, { globalAlpha: strength * (1 - 0.6 * whirl), fillStyle: "#ffd780" });
      g.beginPath();
      g.arc(x, y, 2.3, 0, 7);
      g.fill();
    }
  }

  return {
    lay(width: number, height: number, side: boolean) {
      if (!width || !height) return;
      [W, H, isSide, dpr] = [width, height, side, Math.min(3, devicePixelRatio || 1)];
      [canvas.width, canvas.height] = [Math.round(W * dpr), Math.round(H * dpr)];
      const wants = WANTS[side ? "side" : "up"];
      const k = Math.min(1, ((side ? W : H) - MARGIN - 4) / wants.reduce((a, b) => a + b));
      scale = k;
      let R = side ? Math.max(430, H * 1.2) : Math.max(500, W * 1.36);
      [cx, cy] = side ? [MARGIN + R, H / 2] : [W / 2, MARGIN + R];
      rings = wants.map((want) => {
        const h = want * k;
        const mid = R - h / 2;
        const ring = { R, h, mid, most: mid * Math.asin(Math.min(0.999, ((side ? H : W) / 2 + 14) / (R - h * 0.2))) };
        R -= h;
        return ring;
      });
      sets = Object.fromEntries(CUTS.map((grain) => {
        const { v, size, minor, small, arc, tick } = SET[side ? "side" : "up"][grain];
        const by = (n?: number) => n && n * k;
        return [grain, { v: v * k, size: size * Math.max(0.8, k), minor, small: by(small), arc: by(arc), tick: by(tick) }];
      })) as Record<Cut, Setting>;
      stamps.clear();
      under = layer(metal);
      over = layer(shade);
      there = layer(fade);
      isFirst = true;
    },
    forgetWords: () => stamps.clear(),
    /** Which engraving a finger is on. */
    hit(x: number, y: number): Cut | null {
      if (x < -6 || x > W + 6 || y < -8 || y > H + 12) return null;
      const r = Math.hypot(x - cx, y - cy);
      if (r > rings[0].R + MARGIN) return null;
      const found = rings.findIndex(({ R, h }) => r > R - h);
      const ring = found < 0 ? 4 : found;
      const cuts = RINGS[ring] as readonly Cut[];
      return cuts[cuts.length > 1 && rings[ring].R - r >= rings[ring].h * split(ring) ? 1 : 0];
    },
    /** How far along its ring a finger is from the index. */
    along: (grain: Cut, x: number, y: number) => (isSide ? Math.atan2(y - cy, cx - x) : Math.atan2(x - cx, cy - y)) * rings[ringOf(grain)].mid,
    /** For a walk: where a mark is on the screen. */
    where: (grain: Cut, s: number) => spot(ringOf(grain), s, sets[grain].v),
    /** True while something still eases. */
    draw(shown: Shown, seconds: number): boolean {
      if (!under || !over || !there) return false;
      const { disc, at, stand } = shown;
      if (disc !== of) [of, texts] = [disc, new Map()];
      const ease = isCalm() || isFirst ? 1 : 1 - Math.exp(-seconds / 0.09);
      let isEasing = false;
      const toward = (from: number, to: number) => {
        const next = from + (to - from) * ease;
        if (Math.abs(next - to) < 0.004) return to;
        isEasing = true;
        return next;
      };
      blank = toward(blank, isBlank({ at, said: null }, "month") ? 1 : 0);
      for (const grain of CUTS) {
        lit[grain] = toward(lit[grain], isLit(stand, grain) ? 1 : 0);
        const here = markAt(disc, grain, at);
        const glow = glows[grain];
        if (!glow.has(here)) glow.set(here, 0);
        for (const [i, was] of glow) {
          const next = toward(was, i === here ? 1 : 0);
          if (next === 0) glow.delete(i);
          else glow.set(i, next);
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.drawImage(under, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.save();
      for (let ring = 0; ring < 5; ring++) {
        const isGone = ring > 1 && blank > 0.99;
        const p = isGone ? seen[ring] : shown.px(ring);
        const moved = isFirst ? 0 : Math.abs(p - seen[ring]);
        seen[ring] = p;
        // What is not drawn has nothing left to ease, or it would be drawn for ever.
        if (isGone) whirls[ring] = 0;
        else drawRing(ring, shown, p, moved, ring > 1 ? 1 - blank : 1, seconds);
        if (whirls[ring] > 0.02) isEasing = true;
      }
      g.restore();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-atop";
      g.drawImage(over, 0, 0);
      g.globalCompositeOperation = "source-over";
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      // What the rings are read against: a hair that stands still, over the ticks and never over the words.
      for (let ring = 0; ring < 5; ring++) {
        const cuts = RINGS[ring] as readonly Cut[];
        const on = Math.max(...cuts.map((grain) => lit[grain]));
        const v = sets[cuts.at(-1)!].tick ?? 0;
        const [a, b] = spot(ring, 0, v ? v - 5 : -4);
        const [c, d] = spot(ring, 0, v + (isSide ? 8 : v ? 9 : 11));
        Object.assign(g, { lineCap: "round", strokeStyle: on > 0.5 ? "#ffe9b8" : INK.gold, globalAlpha: (0.42 + 0.58 * on) * (ring > 1 ? 1 - 0.75 * blank : 1), lineWidth: 1 + 0.3 * on });
        g.beginPath();
        g.moveTo(a, b);
        g.lineTo(c, d);
        g.stroke();
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "destination-in";
      g.drawImage(there, 0, 0);
      g.globalCompositeOperation = "source-over";
      isFirst = false;
      return isEasing;
    },
  };
}
