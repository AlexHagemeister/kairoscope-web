import { spokenName, type Entry } from "@/core/entry";
import { history } from "@/core/history";
import type { Item } from "@/core/layout";
import { formatTiming } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";

/** What there is to read about something on the line. */
export interface Description {
  id: string;
  /** Empty when the person gave none. */
  name: string;
  /** What to call it where there is nothing else of it to see. */
  called: string;
  when: string;
  words?: string;
  source?: { title: string; url: string };
  /** The person's own, so it can be changed. */
  entry?: Entry;
}

export const BIG_BANG_ID = "big-bang";

export const HISTORY_ITEMS: readonly Item[] = history.map(({ id, name, start, end, importance }) =>
  ({ id, kind: "history", name, timing: { start, end }, importance }));

const worldById = new Map(history.map((item) => [item.id, item]));
const locale = () => new Intl.DateTimeFormat().resolvedOptions().locale;

export function describeEntry(entry: Entry, photos = 1): Description {
  const { id, name, timing, words } = entry;
  return { id, name, called: spokenName(entry, photos), when: formatTiming(timing, locale(), intlZones), words, entry };
}

export function describeHistory(id: string): Description | null {
  const item = worldById.get(id);
  if (!item) return null;
  const { name, text, start, end, source } = item;
  return { id, name, called: name, when: formatTiming({ start, end }, locale()), words: text, source };
}
