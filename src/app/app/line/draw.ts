// Draws one frame. The numbers are the prototype's, tuned by Alex (DESIGN.md). Entries and history
// will be drawn here too, from a layout worked out in core.

import { tickReach, ticks, type Moment, type View, type Zone } from "@/core/time";
import { xOf } from "@/core/view";
import { beginningOf, drawBeginning, type Beginning, type Shape } from "./beginning";

const GOLD = "#E8C56A";
const GOLD_BRIGHT = "#FFD780";
const LABEL = "#9C8A5E";
/** Ticks and words over the light at the beginning go toward this, so they stay readable. */
const LIT = "#FFEBC2";
const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
function litFrom(hex: string, lit: number): string {
  if (lit === 0) return hex;
  const to = channels(LIT);
  return `rgb(${channels(hex).map((from, i) => Math.round(from + (to[i] - from) * lit)).join(",")})`;
}
/** GOLD_BRIGHT, for glows. */
const GLOW = "255,215,128";

export interface Scene {
  view: View;
  now: Moment;
  height: number;
  zone: Zone;
  locale: string;
  /** The family the page loaded Jost under. */
  fontFamily: string;
  shape: Shape;
  /** Time on the page, for what moves by itself. */
  ms: number;
  /** The phone asks for less motion. */
  calm: boolean;
}

export function draw(ctx: CanvasRenderingContext2D, { view, now, height, zone, locale, fontFamily, shape, ms, calm }: Scene) {
  const { width } = view;
  const cy = height / 2;
  const nowX = xOf(now, view);
  const beginning = beginningOf(view, height, shape);
  ctx.clearRect(0, 0, width, height);

  drawBeginning(ctx, view, height, beginning, ms, calm);

  // Only the past is drawn. The dot is the pen.
  const from = Math.max(0, beginning.x);
  const to = Math.min(nowX, width);
  if (to > from) {
    ctx.strokeStyle = lineInk(ctx, beginning, from, to);
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(from, cy);
    ctx.lineTo(to, cy);
    ctx.stroke();
  }

  const ruler = ticks(view, zone, locale);
  // One row for every label, below the tallest tick, so no tick crosses a word.
  const labelY = cy + tickReach(ruler.topRank, height) + 24;
  ctx.lineCap = "round";
  ctx.textAlign = "center";
  ctx.font = `300 15px ${fontFamily}`;
  for (const { x, rank, opacity, drawn, labelTier, label, labelOpacity } of ruler.ticks) {
    const alpha = opacity;
    if (alpha <= 0) continue;
    const lit = beginning.litAt(x);
    if (drawn) {
      // Near the Big Bang there is not much room yet, and no tick is taller than what has opened.
      const reach = Math.min(tickReach(rank, height), beginning.openAt(x) * 0.8);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = litFrom(labelTier ? GOLD_BRIGHT : GOLD, lit);
      ctx.lineWidth = rank > 0.7 ? 1.8 : 1.15;
      ctx.beginPath();
      ctx.moveTo(x, cy - reach);
      ctx.lineTo(x, cy + reach);
      ctx.stroke();
    }
    if (label !== null) {
      ctx.globalAlpha = alpha ** (1 - lit / 2) * labelOpacity * 0.95;
      ctx.fillStyle = litFrom(LABEL, lit);
      ctx.fillText(label, x, labelY);
    }
  }

  ctx.globalAlpha = 1;
  if (nowX > -80 && nowX < width + 80) drawDot(ctx, nowX, cy, height, now);
}

/** The line is lost in the fog, and strong where light can cross. The fog is the veil. */
function lineInk(ctx: CanvasRenderingContext2D, { fogAt }: Beginning, from: number, to: number) {
  if (fogAt(from) === 0) return GOLD;
  const ink = ctx.createLinearGradient(from, 0, to, 0);
  for (let i = 0; i <= 24; i++) {
    ink.addColorStop(i / 24, `rgba(232,197,106,${1 - 0.75 * fogAt(from + ((to - from) * i) / 24)})`);
  }
  return ink;
}

/** The present: a faint glow and a dot, breathing once every two seconds. */
function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, now: Moment) {
  const pulse = 1 + 0.04 * Math.sin(now.sec * Math.PI);
  const radius = (Math.min(30, height * 0.042) + 8) * 1.4 * pulse;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, `rgba(${GLOW},0.10)`);
  glow.addColorStop(1, `rgba(${GLOW},0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, 6 * pulse, 0, Math.PI * 2);
  ctx.fillStyle = GOLD_BRIGHT;
  ctx.fill();
}

