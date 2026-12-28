// What is being erased right now, by ID. It is kept apart from the screens, because closing one does
// not stop the request: opened again, it must still say so.

import { useSyncExternalStore } from "react";

export interface Erasing {
  busy: boolean;
  /** Why the last try failed, until it is cleared. */
  problem: string | null;
}
const NOTHING: Erasing = { busy: false, problem: null };

export function createErasing() {
  let all: ReadonlyMap<string, Erasing> = new Map();
  const listeners = new Set<() => void>();
  function set(id: string, to: Erasing | null) {
    const others = [...all].filter(([other]) => other !== id);
    all = new Map(to ? [...others, [id, to]] : others);
    for (const listener of listeners) listener();
  }
  const get = (id: string) => all.get(id) ?? NOTHING;
  return {
    all: () => all,
    get,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async run(id: string, erase: () => Promise<{ ok: true } | { ok: false; message: string }>) {
      if (get(id).busy) return;
      set(id, { busy: true, problem: null });
      const answer = await erase();
      // What is erased stays so, and must not offer anything again while it fades from the screen.
      if (!answer.ok) set(id, { busy: false, problem: answer.message });
    },
    /** What went wrong has been read. It never hides that something is being erased. */
    clear(id: string) {
      if (get(id).problem) set(id, null);
    },
  };
}

/** One for the page. IDs are never shared between people. */
export const erasing = createErasing();
const NONE: ReadonlyMap<string, Erasing> = new Map();
export function useErasing(): (id: string | undefined) => Erasing {
  const all = useSyncExternalStore(erasing.subscribe, erasing.all, () => NONE);
  return (id) => (id !== undefined && all.get(id)) || NOTHING;
}
