import type { Entry } from "@/core/entry";
import { history } from "@/core/history";
import type { Item } from "@/core/layout";
import { BIG_BANG_YEARS_AGO, formatTiming, type EntryTiming } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";

/** What there is to read about something on the line. */
export interface Description {
  id: string;
  name: string;
  when: string;
  words?: string;
  source?: { title: string; url: string };
  /** The person's own, so it can be changed. */
  entry?: Entry;
}

export const BIG_BANG_ID = "big-bang";
/**
 * The line starts at the Big Bang, so that is where it stands and where its name goes. Its words still
 * come from the date in the list, which is uncertain by 20 million years.
 */
const FIRST_INSTANT: EntryTiming = {
  start: {
    v: 1,
    from: { year: 1 - BIG_BANG_YEARS_AGO, month: 1, day: 1, hour: 0, minute: 0, second: 0, ms: 0, offsetMin: 0 },
    about: false,
  },
  end: null,
};

export const HISTORY_ITEMS: readonly Item[] = history.map(({ id, name, start, end, importance }) =>
  ({ id, kind: "history", name, timing: id === BIG_BANG_ID ? FIRST_INSTANT : { start, end }, importance }));

const worldById = new Map(history.map((item) => [item.id, item]));
const locale = () => new Intl.DateTimeFormat().resolvedOptions().locale;

export function describeEntry(entry: Entry): Description {
  const { id, name, timing, words } = entry;
  return { id, name, when: formatTiming(timing, locale(), intlZones), words, entry };
}

export function describeHistory(id: string): Description | null {
  const item = worldById.get(id);
  if (!item) return null;
  const { name, text, start, end, source } = item;
  return { id, name, when: formatTiming({ start, end }, locale()), words: text, source };
}
