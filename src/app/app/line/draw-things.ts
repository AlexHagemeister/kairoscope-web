// Draws what is on the line. Where everything goes is worked out in core/layout.

import { nameRise, type PlumbPiece, type Group, type Layout, type Mark, type ShapeStop, type Stack } from "@/core/layout";
import type { Beginning } from "./beginning";
import { BIG_BANG_ID } from "./describe";
import { litFrom } from "./draw";
import type { Shown } from "./pictures";

/** How names are drawn at a size of 1, and so how they must be measured. */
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
  drawShape(ctx, mark, y, look.shape, strength, look.dot * mark.size + lit * 0.5, look.line * mark.size + lit * 0.5, beginning);
  if (!mark.name) return;
  const { text, left, width, size } = mark.name;
  ctx.globalAlpha = strength * mark.name.opacity;
  // Over the light at the beginning, words go pale like the ruler's.
  ctx.fillStyle = litFrom(lit > 0.5 && mark.item.kind === "own" ? GOLD_BRIGHT : look.name, beginning.litAt(left + width / 2));
  ctx.textAlign = "left";
  write(ctx, text, left, y - nameRise(size), size);
}

/** Safari puts the foot of level letters on a whole pixel, and in a slow zoom they would hop from one to the next. Turned by a hundredth of a px over a name, they do not. */
const NOT_QUITE_LEVEL = 1e-4;

/** Letters at a share of their size. They are drawn as shapes at that size, and so stay sharp, and are exactly that much wider. */
function write(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.rotate(NOT_QUITE_LEVEL);
  ctx.fillText(text, 0, 0);
  ctx.restore();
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

/** Closer than this, marks are one, and the more there are in it the larger it is. */
const MARK_PX = 3;
/** Where many photos will be, on the line itself: a small dot for each place, up to about the size of one thing alone. */
export function drawMarks({ ctx, cy }: Brush, places: readonly { x: number; count: number }[], opacity: number) {
  const counts = new Map<number, number>();
  for (const { x, count } of places) counts.set(Math.round(x / MARK_PX), (counts.get(Math.round(x / MARK_PX)) ?? 0) + count);
  ctx.fillStyle = `rgb(${GOLD_BRIGHT})`;
  for (const [at, count] of counts) {
    const share = Math.min(1, Math.log2(count) / 5);
    ctx.globalAlpha = opacity * (0.7 + 0.3 * share);
    circle(ctx, at * MARK_PX, cy, 1.8 + 2.4 * share);
  }
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  { item, left, right, stops, dot, center, span, size }: Mark,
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
    const height = span ? line : LOOSE_PX * size;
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

export function drawCounts({ ctx, cy }: Brush, groups: readonly Group[], more: Layout["more"], total: number, isUnder: boolean, opacity: number) {
  ctx.textAlign = "center";
  for (const { count, x, y, width, height, left, right, size, opacity: strength } of groups) {
    ctx.fillStyle = `rgb(${GOLD})`;
    ctx.globalAlpha = opacity * strength * 0.85;
    if (count === 1) {
      circle(ctx, x, cy + y, 2.5 * size);
      continue;
    }
    write(ctx, String(count), x, cy + y + 4.5 * size, size);
    ctx.globalAlpha = opacity * strength;
    ctx.strokeStyle = `rgb(${DIM})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - width / 2, cy + y - height / 2, width, height, height / 2);
    ctx.stroke();
    if (count < total) continue;
    // A whole life against the ages: how much of the line it is.
    const long = Math.max(5, right - left);
    const from = (left + right - long) / 2;
    ctx.globalAlpha = opacity * strength * Math.min(1, Math.max(0, (WHOLE_LIFE_PX - (right - left)) / 15));
    ctx.fillStyle = `rgb(${GOLD_BRIGHT})`;
    ctx.beginPath();
    ctx.roundRect(from, cy + y + (isUnder ? height / 2 + 1.5 : -height / 2 - 4.5), long, 3, 1.5);
    ctx.fill();
  }
  if (more) {
    ctx.textAlign = "left";
    ctx.fillStyle = `rgb(${LABEL})`;
    ctx.globalAlpha = opacity * more.opacity;
    ctx.fillText(more.name === null ? `and ${more.count} more` : `and ${more.name}`, more.left, cy + more.y);
  }
}

const GROUND = "5,4,3";
/** How bright a picture is until it is touched. The dot stays the brightest thing there is. */
const PICTURE_STRENGTH = 0.8;
/** How the pictures of a stack lie: turned, and moved by a share of their height, by how many lie on each. Always the same. */
const FAN = [{ turn: 0, x: 0, y: 0 }, { turn: -5, x: -0.06, y: -0.01 }, { turn: 4, x: 0.065, y: 0 }, { turn: 0, x: 0, y: 0 }];
const ROUND_PX = 4;
const COUNT_FONT_PX = 12;
const COUNT_PX = 18;
/** In the picture's corner, and not past it, where a name begins. */
const COUNT_IN_PX = 5;

/** `lit` says how strongly one of its pictures is lit, 0 to 1, and `picture` gives what has come of it. */
export function drawStack({ ctx, cy }: Brush, { x, y, size, sheets, cover }: Stack, opacity: number,
  lit: (entryId: string) => number, picture: (id: string) => Shown | undefined) {
  const middle = cy + y;
  for (const { picture: { id, entryId }, width, depth, opacity: strength } of sheets.toReversed()) {
    const [over, under] = [FAN[Math.floor(depth)], FAN[Math.ceil(depth)]];
    const mix = (of: "turn" | "x" | "y") => over[of] + (under[of] - over[of]) * (depth % 1);
    // A narrow one shows as much from under a wide one.
    const aside = Math.sign(mix("x")) * Math.min(1, Math.abs(mix("x")) / 0.02) * Math.max(0, (cover - width) / 2);
    const share = opacity * strength;
    ctx.save();
    ctx.translate(x + mix("x") * size + aside, middle + mix("y") * size);
    ctx.rotate((mix("turn") * Math.PI) / 180);
    const small = 1 - 0.07 * Math.min(1, depth);
    ctx.scale(small, small);
    // A dark edge, so that one lies apart from the next.
    ctx.globalAlpha = share;
    ctx.fillStyle = `rgb(${GROUND})`;
    box(ctx, 0, 0, width + 3, size + 3, ROUND_PX + 1.5);
    ctx.fill();
    const shown = picture(id);
    if (!shown || shown.strength < 1) {
      ctx.fillStyle = `rgb(${DIM})`;
      ctx.globalAlpha = share * 0.35;
      box(ctx, 0, 0, width, size, ROUND_PX);
      ctx.fill();
    }
    if (shown) {
      ctx.save();
      box(ctx, 0, 0, width, size, ROUND_PX);
      ctx.clip();
      ctx.globalAlpha = share * shown.strength * (PICTURE_STRENGTH + (1 - PICTURE_STRENGTH) * lit(entryId));
      // Cut and never stretched, while the shape it was drawn for is not the one it turned out to have.
      const { image } = shown;
      const [wide, high] = [Math.min(image.width, (image.height * width) / size), Math.min(image.height, (image.width * size) / width)];
      ctx.drawImage(image, (image.width - wide) / 2, (image.height - high) / 2, wide, high, -width / 2, -size / 2, width, size);
      ctx.restore();
    }
    // A picture taken at night still has an end.
    const light = lit(entryId);
    for (const [color, alpha, line] of [[LABEL, 0.3 * (1 - light), 0.75], [GOLD_BRIGHT, light, 1.25]] as const) {
      ctx.globalAlpha = share * alpha;
      ctx.strokeStyle = `rgb(${color})`;
      ctx.lineWidth = line;
      box(ctx, 0, 0, width - 0.75, size - 0.75, ROUND_PX);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Dimmer than anything it passes, so that many side by side are no fence. */
const PLUMB_STRENGTH = 0.5;
/** From when a picture is on the ruler down to it. */
export function drawPlumb({ ctx, cy }: Brush, { x, plumb: { width } }: Stack, pieces: readonly PlumbPiece[], opacity: number, lit: number) {
  if (pieces.length === 0) return;
  // The same light, spread over more.
  const wide = Math.max(1, width);
  const strength = opacity * (PLUMB_STRENGTH + (1 - PLUMB_STRENGTH) * lit) / Math.sqrt(wide);
  const color = lit > 0.5 ? GOLD_BRIGHT : LABEL;
  if (wide < 3) ctx.fillStyle = `rgb(${color})`;
  else {
    const soft = ctx.createLinearGradient(x - wide / 2, 0, x + wide / 2, 0);
    for (const [at, alpha] of [[0, 0], [0.25, 0.6], [0.5, 1], [0.75, 0.6], [1, 0]]) soft.addColorStop(at, `rgba(${color},${alpha})`);
    ctx.fillStyle = soft;
  }
  for (const { top, bottom, opacity: share } of pieces) {
    ctx.globalAlpha = strength * share;
    ctx.fillRect(x - wide / 2, cy + top, wide, bottom - top);
  }
}

/** What the moment under a stack is called. It lights up with it. */
export function drawPhotoName({ ctx, cy, beginning }: Brush, { name }: Stack, opacity: number, lit: number) {
  if (!name) return;
  ctx.textAlign = "left";
  ctx.globalAlpha = opacity * name.opacity * (LOOKS.own.strength + (1 - LOOKS.own.strength) * lit);
  ctx.fillStyle = litFrom(lit > 0.5 ? GOLD_BRIGHT : LOOKS.own.name, beginning.litAt(name.left + name.width / 2));
  write(ctx, name.text, name.left, cy + name.y, name.size);
}

/** How many photos lie there. Without the ring that a number of entries has. */
export function drawPhotoCount({ ctx, cy }: Brush, { x, y, size, sheets, count, counted }: Stack, opacity: number, family: string) {
  if (counted === 0) return;
  ctx.save();
  ctx.font = `400 ${COUNT_FONT_PX}px ${family}`;
  ctx.textAlign = "center";
  const text = String(count);
  const width = Math.max(COUNT_PX, ctx.measureText(text).width + 10);
  const right = x + sheets[0].width / 2 - COUNT_IN_PX;
  const [left, top] = [right - width / 2, cy + y + size / 2 - COUNT_IN_PX - COUNT_PX];
  ctx.globalAlpha = opacity * counted;
  ctx.fillStyle = `rgb(${GROUND})`;
  box(ctx, left, top, width, COUNT_PX, COUNT_PX / 2);
  ctx.fill();
  ctx.fillStyle = `rgb(${LABEL})`;
  ctx.fillText(text, left, top + 4);
  ctx.restore();
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.roundRect(x - width / 2, y - height / 2, width, height, radius);
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}
