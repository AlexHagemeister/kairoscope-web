import type { Mark } from "./frame";
import type { Stack } from "./pictures";
import { NAME_TALL_PX, nameRise } from "./tuning";
import { footOf } from "./words";

/** Something on the screen that names must not print over. Px from the left, and from the line, negative above it. */
export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** A name is gone this near to it, and comes in over the next px. */
const NEAR_PX = 6;
const FADE_PX = 16;

/** How much of a name on a baseline can show beside `boxes`. `foot` is the last baseline, where it has more than one. */
function freeOf({ left, width, size }: { readonly left: number; readonly width: number; readonly size: number }, baseline: number, boxes: readonly Box[], foot = baseline): number {
  const [top, bottom] = [baseline - NAME_TALL_PX * size, foot + 4 * size];
  return boxes.reduce((least, box) => {
    if (box.bottom <= top || box.top >= bottom) return least;
    const gap = Math.max(box.left - left - width, left - box.right);
    return Math.min(least, Math.max(0, Math.min(1, (gap - NEAR_PX) / FADE_PX)));
  }, 1);
}

/** The marks with the names faded that would touch one of `boxes`. Their shapes stay, and a finger finds what is seen. */
export function clearOf(marks: readonly Mark[], boxes: readonly Box[]): Mark[] {
  return marks.map((mark) => {
    const { name, y } = mark;
    if (!name) return mark;
    const free = freeOf(name, y - nameRise(name.size), boxes);
    return free === 1 ? mark : { ...mark, name: { ...name, opacity: name.opacity * free } };
  });
}

/** The same for the names of moments under their pictures, beside something that shows as strongly as `share`. */
export function namesClearOf(stacks: readonly Stack[], box: Box, share: number): Stack[] {
  return stacks.map((stack) => {
    const { name } = stack;
    const free = name ? 1 - share * (1 - freeOf(name, name.y, [box], footOf(name))) : 1;
    return free === 1 ? stack : { ...stack, name: name && { ...name, opacity: name.opacity * free } };
  });
}
