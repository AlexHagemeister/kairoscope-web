// Draws what is on the line. Where everything goes is worked out in core/layout.

import { NAME_RISE_PX, type Group, type Layout, type Mark, type ShapeStop } from "@/core/layout";
import { strengthAt, type Veil } from "./veil";

/** How names are drawn, and so how they must be measured. */
export const nameFont = (family: string) => `300 13px ${family}`;

const GOLD = "232,197,106";
const GOLD_BRIGHT = "255,215,128";
const LABEL = "156,138,94";

/** A person's own is the warm gold of the dot. History is the gold of the ruler's words, and smaller. */
const LOOKS = {
  own: { shape: GOLD_BRIGHT, name: GOLD, strength: 0.92, dot: 3, line: 2 },
  history: { shape: LABEL, name: LABEL, strength: 0.85, dot: 2.5, line: 1.5 },
} as const;
/** A loose event is a soft stretch, thicker than a span, since it is one thing somewhere in there. */
const LOOSE_PX = 5;
/** In the veil shapes go with the line, and names stay this strong, or the first things would have none. */
const VEILED_NAME = 0.75;

export interface Brush {
  ctx: CanvasRenderingContext2D;
  /** The line's place, in px from the top. */
  cy: number;
  veil: Veil;
}

export function drawMark({ ctx, cy, veil }: Brush, mark: Mark, opacity: number, lit: number) {
  const look = LOOKS[mark.item.kind];
  const strength = opacity * (look.strength + (1 - look.strength) * lit);
  const y = cy + mark.y;
  drawShape(ctx, mark, y, look.shape, strength, look.dot + lit * 0.5, look.line + lit * 0.5, veil);
  if (!mark.name) return;
  const { text, left, width } = mark.name;
  const veiled = Math.max(VEILED_NAME, strengthAt(left + width / 2, veil));
  ctx.globalAlpha = strength * mark.name.opacity * veiled;
  ctx.fillStyle = `rgb(${lit > 0.5 && mark.item.kind === "own" ? GOLD_BRIGHT : look.name})`;
  ctx.textAlign = "left";
  ctx.fillText(text, left, y - NAME_RISE_PX);
}

const GLOW_PX = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3];

/** On the line itself: when the opened thing was. It glows when it is the only one. */
export function drawTrace(brush: Brush, trace: Mark, opacity: number, glows: boolean) {
  const { ctx, cy, veil } = brush;
  const { left, right, stops, dot, center } = trace;
  if (glows) {
    // Faint layers, each narrower, so the glow has no edge.
    for (const reach of GLOW_PX) {
      if (dot < 1) {
        const wider = (x: number) => x + reach * ((2 * (x - left)) / Math.max(1, right - left) - 1);
        const around = stops.map(({ x, alpha }) => ({ x: wider(x), alpha }));
        ctx.globalAlpha = opacity * 0.025 * (1 - dot);
        ctx.fillStyle = fillFor(ctx, left - reach, right + reach, around, GOLD_BRIGHT, veil);
        ctx.beginPath();
        ctx.roundRect(left - reach, cy - reach, right - left + 2 * reach, 2 * reach, reach);
        ctx.fill();
      }
      if (dot > 0) {
        ctx.globalAlpha = opacity * 0.025 * dot * strengthAt(center, veil);
        ctx.fillStyle = `rgb(${GOLD_BRIGHT})`;
        circle(ctx, center, cy, reach);
      }
    }
  }
  drawShape(ctx, trace, cy, GOLD_BRIGHT, opacity, 3.5, 3, veil);
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  { left, right, stops, dot, center, span }: Mark,
  y: number,
  color: string,
  strength: number,
  radius: number,
  line: number,
  veil: Veil,
) {
  if (dot < 1) {
    const height = span ? line : LOOSE_PX;
    ctx.globalAlpha = strength * (1 - dot);
    ctx.fillStyle = fillFor(ctx, left, right, stops, color, veil);
    ctx.fillRect(left, y - height / 2, right - left, height);
  }
  if (dot > 0) {
    ctx.globalAlpha = strength * dot * strengthAt(center, veil);
    ctx.fillStyle = `rgb(${color})`;
    circle(ctx, center, y, radius);
  }
}

/** The color, as strong along its length as the stops say and the veil lets through. */
function fillFor(ctx: CanvasRenderingContext2D, left: number, right: number, stops: readonly ShapeStop[], color: string, veil: Veil) {
  const veiled = left < veil.endX;
  if (right <= left || (!veiled && stops.every(({ alpha }) => alpha === 1))) return `rgb(${color})`;
  const fill = ctx.createLinearGradient(left, 0, right, 0);
  const put = (x: number, alpha: number) =>
    fill.addColorStop(Math.min(1, Math.max(0, (x - left) / (right - left))), `rgba(${color},${(alpha * strengthAt(x, veil)).toFixed(4)})`);
  stops.forEach(({ x, alpha }, i) => {
    const last = stops[i - 1];
    // The veil is a curve, so a long stretch of it needs more than its two ends.
    if (veiled && last) for (let t = 0.125; t < 1; t += 0.125) put(last.x + (x - last.x) * t, last.alpha + (alpha - last.alpha) * t);
    put(x, alpha);
  });
  return fill;
}

/** Narrower than this a whole life shows as one stretch, once its entries have gone (LIFE_PX in core/layout). */
const LIFE_PX = 78;

export function drawCounts({ ctx, cy }: Brush, groups: readonly Group[], more: Layout["more"], total: number, opacity: number) {
  ctx.textAlign = "center";
  for (const { count, x, y, left, right, opacity: strength } of groups) {
    ctx.fillStyle = `rgb(${GOLD})`;
    ctx.globalAlpha = opacity * strength * 0.85;
    if (count === 1) {
      circle(ctx, x, cy + y, 2.5);
      continue;
    }
    ctx.fillText(String(count), x, cy + y + 2.5);
    if (count < total) continue;
    // A whole life against the ages: how much of the line it is.
    const from = Math.min(left, right - 5);
    ctx.globalAlpha = opacity * strength * Math.min(1, Math.max(0, (LIFE_PX - (right - left)) / 15));
    ctx.fillStyle = `rgb(${GOLD_BRIGHT})`;
    ctx.beginPath();
    ctx.roundRect(from, cy + y + 7, right - from, 3, 1.5);
    ctx.fill();
  }
  if (more) {
    ctx.textAlign = "left";
    ctx.fillStyle = `rgb(${LABEL})`;
    ctx.globalAlpha = opacity * more.opacity;
    ctx.fillText(more.name === null ? `and ${more.count} more` : `and ${more.name}`, 16, cy + more.y);
  }
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}
