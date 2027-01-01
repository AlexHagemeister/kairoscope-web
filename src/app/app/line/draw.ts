// Draws one frame of the ruler and the dot. The numbers are the prototype's, tuned by Alex
// (DESIGN.md). What is on the line is drawn over it by things.ts.

import { LABEL_PX, labelBaseline, tickReach, ticks, type Moment, type View, type Zone } from "@/core/time";
import { xOf } from "@/core/view";
import { beginningOf, drawBeginning, type Beginning, type Shape } from "./beginning";

const GOLD = "232,197,106"; // #E8C56A
const GOLD_BRIGHT = "255,215,128"; // #FFD780
const LABEL = "156,138,94"; // #9C8A5E
/** Ticks and words over the light at the beginning go toward this, so they stay readable. */
const LIT = [255, 235, 194];
/** A color as "232,197,106", made paler where it is lit. */
export function litFrom(color: string, lit: number): string {
  if (lit === 0) return `rgb(${color})`;
  return `rgb(${color.split(",").map((from, i) => Math.round(+from + (LIT[i] - +from) * lit)).join(",")})`;
}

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
  /** How much the fog billows, 0 to 1. */
  clouds: number;
  /** How strong the ruler's words are, 0 to 1. */
  words: number;
}

/** Returns where the beginning is, for what is drawn over it. */
export function draw(ctx: CanvasRenderingContext2D, { view, now, height, zone, locale, fontFamily, shape, ms, calm, clouds, words }: Scene): Beginning {
  const { width } = view;
  const cy = height / 2;
  const nowX = xOf(now, view);
  const beginning = beginningOf(view, height, shape);
  ctx.clearRect(0, 0, width, height);

  drawBeginning(ctx, view, height, beginning, ms, calm, clouds);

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
  const labelY = cy + labelBaseline(ruler.topRank, height);
  ctx.lineCap = "round";
  for (const { x, rank, opacity, labelTier } of ruler.ticks) {
    if (opacity <= 0) continue;
    // Near the Big Bang there is not much room yet, and no tick is taller than what has opened.
    const reach = Math.min(tickReach(rank, height), beginning.openAt(x) * 0.8);
    ctx.globalAlpha = opacity;
    ctx.strokeStyle = litFrom(labelTier ? GOLD_BRIGHT : GOLD, beginning.litAt(x));
    ctx.lineWidth = rank > 0.7 ? 1.8 : 1.15;
    ctx.beginPath();
    ctx.moveTo(x, cy - reach);
    ctx.lineTo(x, cy + reach);
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.font = `300 ${LABEL_PX}px ${fontFamily}`;
  for (const { x, text, size, opacity } of ruler.labels) {
    if (opacity <= 0) continue;
    const lit = beginning.litAt(x);
    ctx.globalAlpha = opacity ** (1 - lit / 2) * words;
    ctx.fillStyle = litFrom(LABEL, lit);
    write(ctx, text, x, labelY, size);
  }

  ctx.globalAlpha = 1;
  if (nowX > -80 && nowX < width + 80) drawDot(ctx, nowX, cy, height, now);
  return beginning;
}

/** Safari puts the foot of level letters on a whole pixel, and in a slow zoom they would hop from one to the next. Turned by a hundredth of a px over a name, they do not. */
const NOT_QUITE_LEVEL = 1e-4;

/** Letters at a share of their size. They are drawn as shapes at that size, and so stay sharp, and are exactly that much wider. */
export function write(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.rotate(NOT_QUITE_LEVEL);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** The line is lost in the fog, and strong where light can cross. The fog is the veil. */
function lineInk(ctx: CanvasRenderingContext2D, { fogAt }: Beginning, from: number, to: number) {
  if (fogAt(from) === 0) return `rgb(${GOLD})`;
  const ink = ctx.createLinearGradient(from, 0, to, 0);
  for (let i = 0; i <= 24; i++) {
    ink.addColorStop(i / 24, `rgba(${GOLD},${1 - 0.75 * fogAt(from + ((to - from) * i) / 24)})`);
  }
  return ink;
}

/** The present: a faint glow and a dot, breathing once every two seconds. */
function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, now: Moment) {
  const pulse = 1 + 0.04 * Math.sin(now.sec * Math.PI);
  const radius = (Math.min(30, height * 0.042) + 8) * 1.4 * pulse;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, `rgba(${GOLD_BRIGHT},0.10)`);
  glow.addColorStop(1, `rgba(${GOLD_BRIGHT},0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, 6 * pulse, 0, Math.PI * 2);
  ctx.fillStyle = `rgb(${GOLD_BRIGHT})`;
  ctx.fill();
}

