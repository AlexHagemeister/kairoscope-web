// Draws one frame. The numbers are the prototype's, tuned by Alex (DESIGN.md). Entries and history
// will be drawn here too, from a layout worked out in core.

import { tickReach, ticks, type Moment, type View, type Zone } from "@/core/time";
import { xOf } from "@/core/view";
import { hazeAt, strengthAt, veilOf } from "./veil";

const GOLD = "#E8C56A";
const GOLD_BRIGHT = "#FFD780";
const LABEL = "#9C8A5E";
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
}

export function draw(ctx: CanvasRenderingContext2D, { view, now, height, zone, locale, fontFamily }: Scene) {
  const { width } = view;
  const cy = height / 2;
  const nowX = xOf(now, view);
  const veil = veilOf(view);
  ctx.clearRect(0, 0, width, height);

  drawHaze(ctx, view, height);

  // Only the past is drawn. The dot is the pen.
  const from = Math.max(0, veil.startX);
  const to = Math.min(nowX, width);
  if (to > from) {
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1;
    if (veil.startX < width && veil.endX > 0) {
      const fade = ctx.createLinearGradient(from, 0, to, 0);
      for (let i = 0; i <= 24; i++) {
        const strength = strengthAt(from + ((to - from) * i) / 24, veil);
        fade.addColorStop(i / 24, `rgba(232,197,106,${strength})`);
      }
      ctx.strokeStyle = fade;
    }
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
  for (const { x, rank, opacity, drawn, labelTier, label } of ruler.ticks) {
    const alpha = opacity * strengthAt(x, veil);
    if (alpha <= 0) continue;
    if (drawn) {
      const reach = tickReach(rank, height);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = labelTier ? GOLD_BRIGHT : GOLD;
      ctx.lineWidth = rank > 0.7 ? 1.8 : 1.15;
      ctx.beginPath();
      ctx.moveTo(x, cy - reach);
      ctx.lineTo(x, cy + reach);
      ctx.stroke();
    }
    if (label !== null) {
      ctx.globalAlpha = alpha * 0.95;
      ctx.fillStyle = LABEL;
      ctx.fillText(label, x, labelY);
    }
  }

  ctx.globalAlpha = 1;
  if (nowX > -80 && nowX < width + 80) drawDot(ctx, nowX, cy, height, now);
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

/** Half an ellipse of the dot's own glow, right of the Big Bang, and the same glow evenly left of it. */
function drawHaze(ctx: CanvasRenderingContext2D, view: View, height: number) {
  const haze = hazeAt(view, height);
  if (!haze) return;
  const { x, radiusX, radiusY, alpha } = haze;
  // Eased, so the haze has no visible edge.
  const ease = (glow: CanvasGradient, at: (away: number) => number) => {
    for (let i = 0; i <= 8; i++) {
      const near = 1 - i / 8;
      glow.addColorStop(at(i / 8), `rgba(${GLOW},${alpha * near * near * (3 - 2 * near)})`);
    }
  };
  ctx.save();
  ctx.translate(0, height / 2);
  ctx.scale(1, radiusY);
  if (x > 0) {
    const even = ctx.createLinearGradient(0, -1, 0, 1);
    ease(even, (away) => 0.5 - away / 2);
    ease(even, (away) => 0.5 + away / 2);
    ctx.fillStyle = even;
    ctx.fillRect(0, -1, Math.min(x, view.width), 2);
  }
  if (x < view.width) {
    ctx.translate(x, 0);
    ctx.scale(radiusX, 1);
    const thinning = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    ease(thinning, (away) => away);
    ctx.fillStyle = thinning;
    ctx.fillRect(0, -1, 1, 2);
  }
  ctx.restore();
}
