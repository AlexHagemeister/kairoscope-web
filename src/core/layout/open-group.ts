import { diffSeconds, type Moment, type View } from "../time";
import { gazeOver, viewOf, type Gaze } from "../view";
import { between, momentOf, type Time } from "./early";
import { entriesIn, layout, type Group } from "./frame";
import type { Item, Prepared } from "./prepare";

/** What a group holds spreads over this share of the screen, which leaves room for names. */
const SHARE = 0.6;

/**
 * What opening a group leads to: a closer look, in which some of what it holds shows, or, when
 * looking closer would not part them, the things themselves, in time order.
 */
export function openGroup(prepared: Prepared, group: Group, view: View, now: Moment): { gaze: Gaze } | { items: Item[] } {
  const entries = entriesIn(prepared, group, view, now);
  const items = entries.map((entry) => entry.item);
  if (items.length > 1) {
    const nowTime = diffSeconds(now, prepared.epoch);
    const dot: Time = { seconds: nowTime, rest: 0 };
    const earlier = (a: Time, b: Time) => (between(a, b) < 0 ? b : a);
    const later = (a: Time, b: Time) => (between(a, b) > 0 ? b : a);
    const from = entries.reduce((least, { from: seconds, rest }) => earlier(least, { seconds, rest: rest.from }), dot);
    const to = entries.reduce((most, { to: seconds, rest }) => later(most, earlier({ seconds, rest: rest.to }, dot)), from);
    const gaze = gazeOver(momentOf(from, prepared.epoch), momentOf(to, prepared.epoch), SHARE, now, view.width);
    const held = new Set(items);
    const closer = layout(prepared, viewOf(gaze, now, view.width), now);
    if (closer.marks.some((mark) => held.has(mark.item) && mark.opacity >= 0.5)) return { gaze };
  }
  return { items };
}
