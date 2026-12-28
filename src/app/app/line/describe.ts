import type { Entry } from "@/core/entry";
import { history } from "@/core/history";
import type { Item } from "@/core/layout";
import { formatTiming } from "@/core/time";

/** What there is to read about something on the line. */
export interface Description {
  id: string;
  name: string;
  when: string;
  words?: string;
  source?: { title: string; url: string };
}

export const BIG_BANG_ID = "big-bang";

export const HISTORY_ITEMS: readonly Item[] = history.map(({ id, name, start, end, importance }) =>
  ({ id, kind: "history", name, timing: { start, end }, importance }));

const worldById = new Map(history.map((item) => [item.id, item]));
const locale = () => new Intl.DateTimeFormat().resolvedOptions().locale;

export const describeEntry = ({ id, name, timing, words }: Entry): Description =>
  ({ id, name, when: formatTiming(timing, locale()), words });

export function describeHistory(id: string): Description | null {
  const item = worldById.get(id);
  if (!item) return null;
  const { name, text, start, end, source } = item;
  return { id, name, when: formatTiming({ start, end }, locale()), words: text, source };
}
