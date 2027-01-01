import type { Hang, Layout, Mark } from "./frame";
import type { Stack } from "./pictures";
import { FINGER_PX, LANE_PX, NAME_TALL_PX, nameRise, TOUCHABLE } from "./tuning";
import { footOf } from "./words";

export type Hit = { readonly mark: Mark } | { readonly hang: Hang } | { readonly life: true } | { readonly stack: Stack } | { readonly more: true };

/** Fainter than this, and there is nothing to see. */
const SEEN = 0.05;

/** Two things this close to equally near a finger could each be the one meant. */
const UNSURE_PX = 8;

/** Whether a finger there is clear of everything that can be seen, also of what is too faint to be meant by it. */
export function isClear({ marks, life, hangs, stacks, more }: Layout, x: number, y: number): boolean {
  const seen = <T extends { readonly opacity: number }>(thing: T): T => ({ ...thing, opacity: thing.opacity < SEEN ? 0 : 1 });
  return hits({
    marks: marks.map((mark) => ({ ...seen(mark), name: mark.name && seen(mark.name) })),
    life: life && seen(life),
    hangs: hangs.map(seen),
    stacks: stacks.filter(({ sheets }) => sheets.some(({ opacity }) => opacity >= SEEN)).map((stack) => ({ ...stack, passing: false })),
    more: more && seen(more),
    specks: [],
    rise: 0,
  }, x, y).length === 0;
}

/**
 * What a finger at `x`, `y` may mean, the nearest first. `y` is px from the line, negative above it.
 * Empty when nothing is within reach. One when it is clear: the finger is on it, or it is much the
 * nearest. Several only when they are names or shapes of one thing each, about equally near. A person's own goes before history
 * at the same distance.
 */
export function hits({ marks, life, hangs, stacks, more }: Layout, x: number, y: number): Hit[] {
  const near: { hit: Hit; away: number }[] = [];
  const awayFrom = (left: number, right: number, top: number, bottom: number) =>
    Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  const consider = (hit: Hit, away: number) => {
    if (away <= FINGER_PX) near.push({ hit, away });
  };
  // Backwards, because own marks come after history's.
  for (const mark of marks.toReversed()) {
    if (mark.opacity < TOUCHABLE) continue;
    const name = mark.name && mark.name.opacity >= TOUCHABLE ? mark.name : null;
    const top = mark.y - Math.max(LANE_PX * 0.7, name ? nameRise(name.size) + NAME_TALL_PX * name.size : 0);
    const [left, right] = mark.touch ?? [mark.left, mark.right];
    const shape = left > right ? Infinity : awayFrom(left, right, name ? top : mark.y, mark.y);
    consider({ mark }, name ? Math.min(shape, awayFrom(name.left, name.left + name.width, top, mark.y)) : shape);
  }
  for (const hang of hangs) if (hang.opacity >= TOUCHABLE) consider({ hang }, awayFrom(hang.left, hang.left + hang.width, hang.y - NAME_TALL_PX * hang.size, footOf(hang)));
  if (life && life.opacity >= TOUCHABLE) consider({ life: true }, awayFrom(life.left, life.right, life.y, life.y));
  // Backwards, because the one that lies over another comes after it.
  for (const stack of stacks.toReversed()) {
    // The one that shows most, since a faint one may lie on it.
    const { width, opacity } = stack.sheets.reduce((most, sheet) => (sheet.opacity > most.opacity ? sheet : most));
    // What holds a photo can be touched. What has slid halfway into another means that one, as long as it shows.
    const holder = !stack.passing ? stack : opacity < TOUCHABLE ? undefined : stacks
      .filter((other) => !other.passing && Math.abs(other.x - stack.x) < stack.size)
      .sort((a, b) => Math.abs(a.x - stack.x) - Math.abs(b.x - stack.x))[0];
    if (!holder) continue;
    consider({ stack: holder }, awayFrom(stack.x - width / 2, stack.x + width / 2, stack.y - stack.size / 2, stack.y + stack.size / 2));
    const { name } = stack;
    if (name && name.opacity >= TOUCHABLE) consider({ stack: holder }, awayFrom(name.left, name.left + name.width, name.y - NAME_TALL_PX * name.size, footOf(name)));
  }
  if (more && more.opacity >= TOUCHABLE) consider({ more: true }, awayFrom(more.left, more.left + more.width, more.y - LANE_PX / 2, more.y));

  near.sort((a, b) => a.away - b.away);
  if (near.length === 0) return [];
  const [{ hit: best, away }] = near;
  const isName = (hit: Hit) => "mark" in hit || "hang" in hit;
  if (away === 0 || !isName(best)) return [best];
  return near.filter((other) => isName(other.hit) && other.away <= away + UNSURE_PX).map((other) => other.hit);
}
