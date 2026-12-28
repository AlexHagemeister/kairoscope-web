/** Anything the server keeps a version of: an entry, or a photo. */
interface Versioned {
  readonly id: string;
  readonly version: number;
}

/** What a device knows of a person's entries, or of their photos. Never changed, only replaced. */
export interface Known<T> {
  readonly items: ReadonlyMap<string, T>;
  /** Deleted for good. An answer that was on its way can still hold one of these. */
  readonly gone: ReadonlySet<string>;
}

export const NOTHING_KNOWN: Known<never> = { items: new Map<string, never>(), gone: new Set() };

/**
 * Takes in what the server said. The higher version wins, whichever came first, and what is deleted
 * stays deleted. When there is nothing new it returns `known` itself.
 */
export function learn<T extends Versioned>(known: Known<T>, items: readonly T[], deleted: readonly { readonly id: string }[]): Known<T> {
  const goneNow = deleted.filter(({ id }) => !known.gone.has(id));
  const gone = goneNow.length > 0 ? new Set([...known.gone, ...goneNow.map(({ id }) => id)]) : known.gone;
  const newer = items.filter(({ id, version }) => !gone.has(id) && version > (known.items.get(id)?.version ?? -Infinity));
  if (newer.length === 0 && gone === known.gone) return known;
  const next = new Map(known.items);
  for (const item of newer) next.set(item.id, item);
  for (const { id } of goneNow) next.delete(id);
  return { items: next, gone };
}

/**
 * What was learned since `old`. When the server has lost a device's place, everything is read again
 * while `old` stays on the screen, and then what did not come back goes, but for this.
 */
export const without = <T>(known: Known<T>, old: Known<T>): Known<T> => ({
  items: new Map([...known.items].filter(([id, item]) => old.items.get(id) !== item)),
  gone: new Set([...known.gone].filter((id) => !old.gone.has(id))),
});
