import { earliest, latest, type Moment, type View } from "../time";
import { gazeOver, viewOf, type Gaze } from "../view";
import { layout, type Dash } from "./frame";
import type { Item, Prepared } from "./prepare";

/** What lies in a dash spreads over this share of the screen, which leaves room for names. */
const SHARE = 0.6;

/** What opening a dash leads to: a closer look, where some of it has its lane or it has come apart, or else the spans themselves, in time order. */
export function openDash(prepared: Prepared, { entries }: Dash, view: View, now: Moment): { gaze: Gaze } | { items: Item[] } {
  const items = entries.map(({ item }) => item);
  if (items.length > 1) {
    const from = entries.reduce((least, entry) => earliest(least, entry.from), now);
    const to = entries.reduce((most, entry) => latest(most, earliest(entry.to, now)), from);
    const gaze = gazeOver(from, to, SHARE, now, view.width);
    const held = new Set(items);
    const closer = layout(prepared, viewOf(gaze, now, view.width), now);
    if (closer.marks.some(({ item, opacity }) => held.has(item) && opacity >= 0.5)) return { gaze };
    const parts = closer.dashes.map((dash) => dash.entries.filter(({ item }) => held.has(item)).length);
    if (parts.some((count) => count > 0 && count < items.length)) return { gaze };
  }
  return { items };
}
