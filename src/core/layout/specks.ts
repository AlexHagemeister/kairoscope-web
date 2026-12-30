// Where a person's photos are on the line itself. A picture hangs under its time and a stack under the mean of many, so the
// line says which times those are: a speck for each photo, and a soft stretch for one that nobody knows the time of that closely.

import { diffSeconds, type View } from "../time";
import type { Range } from "./groups";
import { strengthAt, type Pictures } from "./pictures";
import { MIN_SHAPE_PX, OPEN_PX, PHONE_PX, PICTURE_LEAVES_SCREENS, SPECK_PX } from "./tuning";

export interface Speck {
  readonly x: number;
  /** For a photo from sometime in a stretch of so many px, with `x` in its middle. 0 for a speck. */
  readonly width: number;
  /** About how many photos lie within SPECK_PX of it: the more, the larger. */
  readonly crowd: number;
  readonly opacity: number;
  /** Of `Pictures.placed`. */
  readonly range: Range;
}

/** Photos this near to each other are drawn once. Nobody sees which of them moved. */
const SAME_PX = 0.25;
const FAINT = 0.004;

/**
 * Those on the screen, from left to right, and stretches before specks. By the times alone and the zoom, so that travel only
 * moves them, and each grows with the ones around it bit by bit. A stretch comes from a speck as a loose event's does from its dot.
 */
export function specksAt({ placed }: Pictures, { center, secPerPx: zoom, width }: View): Speck[] {
  const xOf = (i: number) => width / 2 + diffSeconds(placed[i].anchor, center) / zoom;
  /** The first that stands at `x` or right of it. */
  const from = (x: number) => {
    let [low, high] = [0, placed.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (xOf(middle) < x) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  // The widest there is reaches this far from where its picture stands, which can be at one end of it.
  const reach = PICTURE_LEAVES_SCREENS * PHONE_PX;
  const stretches: Speck[] = [];
  const specks: { x: number; weight: number; opacity: number; range: [number, number]; key: number }[] = [];
  for (let i = from(-reach), stop = from(width + reach); i < stop; i++) {
    const { anchor, first, last: end } = placed[i];
    const strength = strengthAt(zoom, placed[i]);
    if (strength < FAINT) continue;
    const x = xOf(i);
    const wide = diffSeconds(end, first) / zoom;
    const open = Math.min(1, Math.max(0, (wide - MIN_SHAPE_PX) / (OPEN_PX - MIN_SHAPE_PX)));
    if (open > 0) {
      // Several with no more to say than "2009" are one stretch.
      const middle = width / 2 + diffSeconds(first, center) / zoom + wide / 2;
      const last = stretches.at(-1);
      if (last && last.x === middle && last.width === wide) stretches[stretches.length - 1] = { ...last, crowd: last.crowd + 1, range: [last.range[0], i + 1] };
      else if (middle + wide / 2 > 0 && middle - wide / 2 < width) stretches.push({ x: middle, width: wide, crowd: 1, opacity: strength * open, range: [i, i + 1] });
    }
    const weight = strength * (1 - open);
    if (weight < FAINT || x < -2 * SPECK_PX || x > width + 2 * SPECK_PX) continue;
    // Cut by the clock and not by the screen, and from the latest, since seconds counted from one photo billions of years old are too rough.
    const key = Math.floor(diffSeconds(placed[placed.length - 1].anchor, anchor) / (SAME_PX * zoom));
    const last = specks.at(-1);
    if (last?.key !== key) specks.push({ x, weight, opacity: weight, range: [i, i + 1], key });
    else {
      last.weight += weight;
      last.x += ((x - last.x) * weight) / last.weight;
      last.opacity = Math.max(last.opacity, weight);
      last.range[1] = i + 1;
    }
  }
  let near = 0;
  return [...stretches, ...specks.map(({ x, opacity, range }): Speck => {
    while (x - specks[near].x > SPECK_PX) near++;
    let crowd = 0;
    for (let k = near; k < specks.length && specks[k].x - x < SPECK_PX; k++) crowd += specks[k].weight * (1 - Math.abs(specks[k].x - x) / SPECK_PX);
    return { x, width: 0, crowd, opacity, range };
  })];
}
