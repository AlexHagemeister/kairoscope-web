// Draws what is on the line. Where everything goes is worked out in core/layout.

import { linesOf, NAME_TALL_PX, nameRise, SPECK_PX, type Hang, type Layout, type Mark, type ShapeStop, type Speck, type Stack, type Written } from "@/core/layout";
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

function writeLines(ctx: CanvasRenderingContext2D, name: Written, cy: number) {
  for (const { text, left, y } of linesOf(name)) write(ctx, text, left, cy + y, name.size);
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

/** The more photos there are in one place on the line, the larger its mark: from the first of these for one to both together for 32. */
const [ONE_PX, MANY_PX] = [1.8, 2.4];
/** On the line for good they stay small: a photo is this large and a moment that, and many in one place are larger by the next. */
const [PHOTO_PX, MOMENT_PX, CROWD_PX] = [1.8, 3, 0.7];
/** Where they stand close side by side each is only this large, so that a full year is a thin strand, and no bar like a stretch of time. */
const STRAND_PX = 1.1;
/** How close that is, as `Speck.dense` has it. */
const [APART, CLOSE] = [0.8, 4];
const shareOfMany = (count: number) => Math.min(1, Math.log2(Math.max(1, count)) / 5);
/** Quieter than the dot of now, and solid, so that where two overlap they are one. It is bright when its picture is touched. */
const SPECK = [208, 175, 94];
const SPECK_LIT = GOLD_BRIGHT.split(",").map(Number);
/** The dot of now lies over what is as near to it as the first of these, and a speck is whole from the second. */
const [UNDER_DOT_PX, BESIDE_DOT_PX] = [5, 10];
const STRETCH_STRENGTH = 0.5;

/** On the line itself: when each moment and each photo is. Beside the dot of now they get smaller, so that they never make it another shape. */
export function drawSpecks({ ctx, cy }: Brush, specks: readonly Speck[], nowX: number, opacity: number, lit: (speck: Speck) => number) {
  for (const speck of specks) {
    const { x, width, crowd } = speck;
    const light = lit(speck);
    ctx.globalAlpha = opacity * speck.opacity * (width > 0 ? STRETCH_STRENGTH + (1 - STRETCH_STRENGTH) * light : 1);
    if (width > 0) {
      ctx.fillStyle = fillFor(ctx, x - width / 2, x + width / 2, SOFT.map(([at, alpha]) => ({ x: x + at * width, alpha })), light > 0.5 ? GOLD_BRIGHT : GOLD);
      ctx.fillRect(x - width / 2, cy - LOOSE_PX / 2, width, LOOSE_PX);
      continue;
    }
    const { dense, moment } = speck;
    const bright = Math.max(light, moment);
    ctx.fillStyle = `rgb(${SPECK.map((from, i) => Math.round(from + (SPECK_LIT[i] - from) * bright)).join()})`;
    const alone = PHOTO_PX + (MOMENT_PX - PHOTO_PX) * moment + CROWD_PX * shareOfMany(crowd);
    const radius = alone + (Math.min(alone, STRAND_PX) - alone) * Math.min(1, Math.max(0, (dense - APART) / (CLOSE - APART)));
    const beside = Math.min(1, Math.max(0, (Math.abs(x - nowX) - UNDER_DOT_PX) / (BESIDE_DOT_PX - UNDER_DOT_PX)));
    circle(ctx, x, cy, (radius + light * 0.8) * beside);
  }
}
/** Strongest in the middle and nothing at the ends, as a loose event is. */
const SOFT = [[-0.5, 0], [-0.4, 0.1], [-0.3, 0.35], [-0.2, 0.65], [-0.1, 0.9], [0, 1], [0.1, 0.9], [0.2, 0.65], [0.3, 0.35], [0.4, 0.1], [0.5, 0]] as const;

/** Where many photos will be, on the line itself: a small dot for each place, up to about the size of one thing alone. */
export function drawMarks({ ctx, cy }: Brush, places: readonly { x: number; count: number }[], opacity: number) {
  const counts = new Map<number, number>();
  for (const { x, count } of places) counts.set(Math.round(x / SPECK_PX), (counts.get(Math.round(x / SPECK_PX)) ?? 0) + count);
  ctx.fillStyle = `rgb(${GOLD_BRIGHT})`;
  for (const [at, count] of counts) {
    const share = shareOfMany(count);
    ctx.globalAlpha = opacity * (0.7 + 0.3 * share);
    circle(ctx, at * SPECK_PX, cy, ONE_PX + MANY_PX * share);
  }
}

/** How far the light under a finger reaches along the line, and up and down. A finger is wider than it is exact, so there is no point in it. */
const [FINGER_ALONG_PX, FINGER_HIGH_PX] = [58, 26];
/** And around the dot, where it means now. */
const FINGER_DOT_PX = 34;

/** Where a finger touches the line. It says that it was felt there, and not when that is. `onDot` is how far it has gone over to the dot, 0 to 1. */
export function drawFinger({ ctx, cy, beginning }: Brush, x: number, nowX: number, onDot: number, opacity: number) {
  const glow = (x: number, along: number, high: number, strength: number) => {
    if (strength <= 0) return;
    ctx.save();
    ctx.translate(x, cy);
    ctx.scale(along, high);
    const light = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [at, alpha] of SOFT) if (at >= 0) light.addColorStop(at * 2, `rgba(${GOLD_BRIGHT},${alpha})`);
    ctx.globalAlpha = strength;
    ctx.fillStyle = light;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  };
  ctx.save();
  ctx.beginPath();
  // There is no line before the beginning or after now.
  ctx.rect(Math.max(-20, beginning.x), 0, Math.max(0, nowX - Math.max(-20, beginning.x)), 2 * cy);
  ctx.clip();
  glow(x, FINGER_ALONG_PX, FINGER_HIGH_PX, 0.22 * opacity * (1 - onDot));
  // The line itself, brighter there.
  glow(x, FINGER_ALONG_PX, 1.6, 0.8 * opacity * (1 - onDot));
  ctx.restore();
  glow(nowX, FINGER_DOT_PX, FINGER_DOT_PX, 0.4 * opacity * onDot);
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

/** From a point on the line down to what hangs from it. */
function drawHair(ctx: CanvasRenderingContext2D, cy: number, x: number, length: number, opacity: number) {
  if (opacity <= 0 || length <= 0) return;
  const fill = ctx.createLinearGradient(0, cy, 0, cy + length);
  fill.addColorStop(0, `rgba(${GOLD_BRIGHT},${HAIR[0]})`);
  fill.addColorStop(1, `rgba(${GOLD_BRIGHT},${HAIR[1]})`);
  ctx.globalAlpha = opacity;
  ctx.fillStyle = fill;
  ctx.fillRect(x - 0.5, cy, 1, length);
}
const HAIR = [0.8, 0.3];
/** Between a hair and what hangs from it. */
const HAIR_GAP_PX = 3;

/** The name of a moment, and the hair it hangs from. */
export function drawHang({ ctx, cy, beginning }: Brush, hang: Hang, strength: number, lit: number) {
  const { x, left, width, y, size, opacity, hair } = hang;
  drawHair(ctx, cy, x, y - NAME_TALL_PX * size - HAIR_GAP_PX, strength * opacity * hair);
  ctx.textAlign = "left";
  ctx.globalAlpha = strength * opacity * (LOOKS.own.strength + (1 - LOOKS.own.strength) * lit);
  ctx.fillStyle = litFrom(GOLD_BRIGHT, beginning.litAt(left + width / 2));
  writeLines(ctx, hang, cy);
}

export const drawStackHair = ({ ctx, cy }: Brush, { x, y, size, hair }: Stack, opacity: number) => drawHair(ctx, cy, x, y - size / 2 - HAIR_GAP_PX, opacity * hair);

/** All of a life's spans, from so far out that they are one. */
export function drawLife({ ctx, cy }: Brush, { left, right, y, opacity: strength }: NonNullable<Layout["life"]>, opacity: number) {
  ctx.fillStyle = `rgb(${GOLD_BRIGHT})`;
  ctx.globalAlpha = opacity * strength * LOOKS.own.strength;
  ctx.fillRect(left, cy + y - LOOKS.own.line / 2, right - left, LOOKS.own.line);
}

export function drawMore({ ctx, cy }: Brush, { count, left, y, opacity: strength }: NonNullable<Layout["more"]>, opacity: number) {
  ctx.textAlign = "left";
  ctx.fillStyle = `rgb(${LABEL})`;
  ctx.globalAlpha = opacity * strength;
  ctx.fillText(`and ${count} more`, left, cy + y);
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

/** What the moment under a stack is called. It lights up with it. */
export function drawPhotoName({ ctx, cy, beginning }: Brush, { name }: Stack, opacity: number, lit: number) {
  if (!name) return;
  ctx.textAlign = "left";
  ctx.globalAlpha = opacity * name.opacity * (LOOKS.own.strength + (1 - LOOKS.own.strength) * lit);
  ctx.fillStyle = litFrom(lit > 0.5 ? GOLD_BRIGHT : LOOKS.own.name, beginning.litAt(name.left + name.width / 2));
  writeLines(ctx, name, cy);
}

/** How many photos lie there. */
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
