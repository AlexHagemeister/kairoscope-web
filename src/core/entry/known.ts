import type { DeletedEntry, Entry } from "./index";

/** What a device knows of a person's entries. Never changed, only replaced. */
export interface Known {
  readonly entries: ReadonlyMap<string, Entry>;
  /** Deleted for good. An answer that was on its way can still hold one of these. */
  readonly gone: ReadonlySet<string>;
}

export const NOTHING_KNOWN: Known = { entries: new Map(), gone: new Set() };

/**
 * Takes in what the server said. The higher version of an entry wins, whichever came first, and what
 * is deleted stays deleted. When there is nothing new it returns `known` itself.
 */
export function learn(known: Known, { entries, deleted }: { entries: readonly Entry[]; deleted: readonly DeletedEntry[] }): Known {
  const goneNow = deleted.filter(({ id }) => !known.gone.has(id));
  const gone = goneNow.length > 0 ? new Set([...known.gone, ...goneNow.map(({ id }) => id)]) : known.gone;
  const newer = entries.filter(({ id, version }) => !gone.has(id) && version > (known.entries.get(id)?.version ?? -Infinity));
  if (newer.length === 0 && gone === known.gone) return known;
  const next = new Map(known.entries);
  for (const entry of newer) next.set(entry.id, entry);
  for (const { id } of goneNow) next.delete(id);
  return { entries: next, gone };
}
