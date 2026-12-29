import type { Mark } from "./frame";
import { NAME_TALL_PX, nameRise } from "./tuning";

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

/** The marks with the names faded that would touch one of `boxes`. Their shapes stay, and a finger finds what is seen. */
export function clearOf(marks: readonly Mark[], boxes: readonly Box[]): Mark[] {
  return marks.map((mark) => {
    const { name, y } = mark;
    if (!name) return mark;
    const [top, bottom] = [y - nameRise(name.size) - NAME_TALL_PX * name.size, y - nameRise(name.size) + 4 * name.size];
    const free = boxes.reduce((least, box) => {
      if (box.bottom <= top || box.top >= bottom) return least;
      const gap = Math.max(box.left - name.left - name.width, name.left - box.right);
      return Math.min(least, Math.max(0, Math.min(1, (gap - NEAR_PX) / FADE_PX)));
    }, 1);
    return free === 1 ? mark : { ...mark, name: { ...name, opacity: name.opacity * free } };
  });
}
