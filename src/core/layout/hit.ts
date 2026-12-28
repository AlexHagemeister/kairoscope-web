import type { Group, Layout, Mark } from "./frame";
import { LANE_PX } from "./tuning";

export type Hit = { readonly mark: Mark } | { readonly group: Group } | { readonly more: true };

/** Half of a finger's 44 px. */
const FINGER_PX = 22;
/** Fainter than this, it is not there for a finger yet. */
const TOUCHABLE = 0.3;

/**
 * What a finger at `x`, `y` means, or null. `y` is px from the line, negative above it. The nearest
 * thing within reach wins, and a person's own wins over history at the same distance.
 */
export function hit({ marks, groups, more }: Layout, x: number, y: number): Hit | null {
  let best: Hit | null = null;
  let nearest = FINGER_PX;
  const consider = (candidate: Hit, left: number, right: number, top: number, bottom: number) => {
    const away = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
    // <= because own marks come after history's.
    if (away <= nearest) {
      best = candidate;
      nearest = away;
    }
  };
  for (const mark of marks) {
    if (mark.opacity < TOUCHABLE) continue;
    const name = mark.name && mark.name.opacity >= TOUCHABLE ? mark.name : null;
    const top = mark.y - LANE_PX * 0.7;
    consider({ mark }, mark.left, mark.right, name ? top : mark.y, mark.y);
    if (name) consider({ mark }, name.left, name.left + name.width, top, mark.y);
  }
  for (const group of groups) {
    if (group.passing || group.opacity < TOUCHABLE) continue;
    consider({ group }, group.x - group.width / 2, group.x + group.width / 2, group.y, group.y);
  }
  if (more && more.opacity >= TOUCHABLE) consider({ more: true }, 0, FINGER_PX * 3, more.y - LANE_PX / 2, more.y);
  return best;
}
