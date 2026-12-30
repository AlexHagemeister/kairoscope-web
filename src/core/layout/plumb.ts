// The plumb line from the ruler down to a picture, which says when the picture is. It is as sharp as the time is known: a hair
// for a photo dated to the second, and soft where the time it may be from is a few px wide. Wider than that there is none, since it would point at a time nobody knows.

import type { Layout } from "./frame";
import type { Stack } from "./pictures";
import { NAME_TALL_PX, nameRise, PLUMB_CLEAR_PX, PLUMB_FADE_PX, PLUMB_GAP_PX, PLUMB_WIDEST_PX } from "./tuning";

export interface PlumbPiece {
  readonly top: number;
  readonly bottom: number;
  readonly opacity: number;
}

/** The pieces it is drawn in, from `from` px below the line down to the picture. It breaks for every name and number in its way, as far as that shows. */
export function plumbOf({ x, y, size, plumb }: Stack, { marks, groups, stacks, more }: Layout, from: number): PlumbPiece[] {
  const to = y - size / 2 - PLUMB_GAP_PX;
  const known = plumb.opacity * Math.min(1, Math.max(0, (PLUMB_WIDEST_PX - plumb.width) / (PLUMB_WIDEST_PX / 2)));
  if (known <= 0 || to <= from) return [];
  const breaks: PlumbPiece[] = [];
  const keepOff = (left: number, right: number, top: number, bottom: number, strength: number) => {
    const away = Math.max(left - x, x - right) - plumb.width / 2 - PLUMB_CLEAR_PX;
    const opacity = strength * Math.min(1, Math.max(0, 1 - away / PLUMB_FADE_PX));
    if (opacity > 0 && bottom > from && top < to) breaks.push({ top: Math.max(from, top), bottom: Math.min(to, bottom), opacity });
  };
  for (const { item, name, y: shape, opacity } of marks) {
    if (item.kind !== "own" || !name) continue;
    const foot = shape - nameRise(name.size);
    keepOff(name.left, name.left + name.width, foot - NAME_TALL_PX * name.size - 2, foot + 4 * name.size, opacity * name.opacity);
  }
  for (const { x: middle, y: row, width, height, opacity } of groups) keepOff(middle - width / 2, middle + width / 2, row - height / 2 - 2, row + height / 2 + 2, opacity);
  for (const { name } of stacks) if (name) keepOff(name.left, name.left + name.width, name.y - NAME_TALL_PX * name.size - 2, name.y + 4 * name.size, name.opacity);
  if (more) keepOff(more.left, more.left + more.width, more.y - NAME_TALL_PX - 2, more.y + 4, more.opacity);
  const ends = [from, to, ...breaks.flatMap(({ top, bottom }) => [top, bottom])].sort((a, b) => a - b);
  return ends.slice(1).flatMap((bottom, i): PlumbPiece[] => {
    const top = ends[i];
    const opacity = breaks.reduce((left, one) => (one.top < bottom && one.bottom > top ? left * (1 - one.opacity) : left), known);
    return bottom - top < 0.5 || opacity < 0.01 ? [] : [{ top, bottom, opacity }];
  });
}
