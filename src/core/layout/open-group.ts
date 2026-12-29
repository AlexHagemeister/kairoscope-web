import { earliest, latest, type Moment, type View } from "../time";
import { gazeOver, viewOf, type Gaze } from "../view";
import { entriesIn, layout, membersOf, type Group } from "./frame";
import type { Item, Prepared } from "./prepare";

/** What a group holds spreads over this share of the screen, which leaves room for names. */
const SHARE = 0.6;

/**
 * What opening a group leads to: a closer look, in which some of what it holds shows or it has come apart into smaller numbers, or, when
 * looking closer would not part them, the things themselves, in time order.
 */
export function openGroup(prepared: Prepared, group: Group, view: View, now: Moment): { gaze: Gaze } | { items: Item[] } {
  const entries = entriesIn(prepared, group, view, now);
  const items = entries.map((entry) => entry.item);
  if (items.length > 1) {
    const from = entries.reduce((least, entry) => earliest(least, entry.from), now);
    const to = entries.reduce((most, entry) => latest(most, earliest(entry.to, now)), from);
    const gaze = gazeOver(from, to, SHARE, now, view.width);
    const held = new Set(items);
    const near = viewOf(gaze, now, view.width);
    const closer = layout(prepared, near, now);
    if (closer.marks.some((mark) => held.has(mark.item) && mark.opacity >= 0.5)) return { gaze };
    const parts = closer.groups.map((part) => membersOf(prepared, part, near, now).filter((item) => held.has(item)).length);
    if (parts.some((count) => count > 0 && count < items.length)) return { gaze };
  }
  return { items };
}
