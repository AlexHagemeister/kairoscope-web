// Draws what is on the line. Where everything goes is worked out in core/layout.

import { NAME_RISE_PX, type Group, type Layout, type Mark, type ShapeStop } from "@/core/layout";
import type { Beginning } from "./beginning";
import { BIG_BANG_ID } from "./describe";
import { litFrom } from "./draw";

/** How names are drawn, and so how they must be measured. */
export const NAME_PX = 13;
export const nameFont = (family: string) => `300 ${NAME_PX}px ${family}`;

const GOLD = "232,197,106";
const GOLD_BRIGHT = "255,215,128";
const LABEL = "156,138,94";
const DIM = "58,48,32";

/** A person's own is the warm gold of the dot. History is the gold of the ruler's words, and smaller. */
const LOOKS = {
  own: { shape: GOLD_BRIGHT, name: GOLD, strength: 0.92, dot: 3, line: 2 },
  history: { shape: LABEL, name: LABEL, strength: 0.85, dot: 2.5, line: 1.5 },
} as const;
/** A loose event is a soft stretch, thicker than a span, since it is one thing somewhere in there. */
const LOOSE_PX = 5;
/** A whole life gets its stretch once that is this short. By then the names under it are gone. */
const WHOLE_LIFE_PX = 50;
export interface Brush {
  ctx: CanvasRenderingContext2D;
  /** The line's place, in px from the top. */
  cy: number;
  beginning: Beginning;
}

export function drawMark({ ctx, cy, beginning }: Brush, mark: Mark, opacity: number, lit: number) {
  const look = LOOKS[mark.item.kind];
  const strength = opacity * (look.strength + (1 - look.strength) * lit);
  const y = cy + mark.y;
  drawShape(ctx, mark, y, look.shape, strength, look.dot + lit * 0.5, look.line + lit * 0.5, beginning);
  if (!mark.name) return;
  const { text, left, width } = mark.name;
  ctx.globalAlpha = strength * mark.name.opacity;
  // Over the light at the beginning, words go pale like the ruler's.
  ctx.fillStyle = litFrom(lit > 0.5 && mark.item.kind === "own" ? GOLD_BRIGHT : look.name, beginning.litAt(left + width / 2));
  ctx.textAlign = "left";
  ctx.fillText(text, left, y - NAME_RISE_PX);
}

const GLOW_PX = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3];

/** On the line itself: when the opened thing was. It glows when it is the only one. */
export function drawTrace(brush: Brush, trace: Mark, opacity: number, glows: boolean) {
  const { ctx, cy, beginning } = brush;
  const { left, right, stops, dot, center } = trace;
  if (glows && trace.item.id !== BIG_BANG_ID) {
    ctx.save();
    ctx.beginPath();
    // Usually the beginning is trillions of px away, so start no further off than a glow is wide.
    const start = Math.max(-20, beginning.x);
    ctx.rect(start, 0, 20_000, 2 * cy);
    ctx.clip();
    // Faint layers, each narrower, so the glow has no edge.
    for (const reach of GLOW_PX) {
      if (dot < 1) {
        const wider = (x: number) => x + reach * ((2 * (x - left)) / Math.max(1, right - left) - 1);
        const around = stops.map(({ x, alpha }) => ({ x: wider(x), alpha }));
        ctx.globalAlpha = opacity * 0.025 * (1 - dot);
        ctx.fillStyle = fillFor(ctx, left - reach, right + reach, around, GOLD_BRIGHT);
        ctx.beginPath();
        ctx.roundRect(left - reach, cy - reach, right - left + 2 * reach, 2 * reach, reach);
        ctx.fill();
      }
      if (dot > 0) {
        ctx.globalAlpha = opacity * 0.025 * dot;
        ctx.fillStyle = `rgb(${GOLD_BRIGHT})`;
        circle(ctx, center, cy, reach);
      }
    }
    ctx.restore();
  }
  drawShape(ctx, trace, cy, GOLD_BRIGHT, opacity, 3.5, 3, beginning);
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  { item, left, right, stops, dot, center, span }: Mark,
  y: number,
  color: string,
  strength: number,
  radius: number,
  line: number,
  beginning: Beginning,
) {
  // The light is its mark.
  if (item.id === BIG_BANG_ID) return;
  // A vague date can reach back past the start of time, and nothing is drawn there.
  const from = Math.max(left, beginning.x);
  if (dot < 1) {
    const height = span ? line : LOOSE_PX;
    ctx.globalAlpha = strength * (1 - dot);
    ctx.fillStyle = fillFor(ctx, left, right, stops, color);
    ctx.fillRect(from, y - height / 2, Math.max(0, right - from), height);
  }
  if (dot > 0) {
    ctx.globalAlpha = strength * dot;
    ctx.fillStyle = `rgb(${color})`;
    circle(ctx, Math.max(center, beginning.x), y, radius);
  }
}

/** The color, as strong along its length as the stops say. */
function fillFor(ctx: CanvasRenderingContext2D, left: number, right: number, stops: readonly ShapeStop[], color: string) {
  if (right <= left || stops.every(({ alpha }) => alpha === 1)) return `rgb(${color})`;
  const fill = ctx.createLinearGradient(left, 0, right, 0);
  for (const { x, alpha } of stops) {
    fill.addColorStop(Math.min(1, Math.max(0, (x - left) / (right - left))), `rgba(${color},${alpha.toFixed(4)})`);
  }
  return fill;
}

export function drawCounts({ ctx, cy }: Brush, groups: readonly Group[], more: Layout["more"], total: number, opacity: number) {
  ctx.textAlign = "center";
  for (const { count, x, y, width, height, left, right, opacity: strength } of groups) {
    ctx.fillStyle = `rgb(${GOLD})`;
    ctx.globalAlpha = opacity * strength * 0.85;
    if (count === 1) {
      circle(ctx, x, cy + y, 2.5);
      continue;
    }
    ctx.fillText(String(count), x, cy + y + 4.5);
    ctx.globalAlpha = opacity * strength;
    ctx.strokeStyle = `rgb(${DIM})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - width / 2, cy + y - height / 2, width, height, height / 2);
    ctx.stroke();
    if (count < total) continue;
    // A whole life against the ages: how much of the line it is.
    const from = Math.min(left, right - 5);
    ctx.globalAlpha = opacity * strength * Math.min(1, Math.max(0, (WHOLE_LIFE_PX - (right - left)) / 15));
    ctx.fillStyle = `rgb(${GOLD_BRIGHT})`;
    ctx.beginPath();
    ctx.roundRect(from, cy + y + height / 2 + 4, right - from, 3, 1.5);
    ctx.fill();
  }
  if (more) {
    ctx.textAlign = "left";
    ctx.fillStyle = `rgb(${LABEL})`;
    ctx.globalAlpha = opacity * more.opacity;
    ctx.fillText(more.name === null ? `and ${more.count} more` : `and ${more.name}`, more.left, cy + more.y);
  }
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}
