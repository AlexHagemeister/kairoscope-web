import type { HistoryDate } from "../time";

/**
 * How much an item matters when there is not room for everything.
 *
 * A layout places items in rank order, 1 first, and leaves out what no longer
 * fits. Between two items of the same rank, the earlier one in time goes first:
 * zoomed far out, everything recent falls on the same few pixels, and the older
 * item is the one that belongs to that scale.
 *
 * 1 a turning point, worth seeing at any zoom that has room for it
 * 2 a landmark of its age
 * 3 fills in the age once you are looking at it
 * 4 detail for a close look
 * 5 only when there is plenty of room
 */
export type Importance = 1 | 2 | 3 | 4 | 5;

export interface HistoryItem {
  /** Never changes once released, even if the name does. */
  id: string;
  name: string;
  /** One sentence, read when the item is opened. */
  text: string;
  start: HistoryDate;
  /** null is an event. Anything else makes it a span. */
  end: HistoryDate | "ongoing" | null;
  importance: Importance;
  /** The page that supports the date. */
  source: { title: string; url: string };
}
