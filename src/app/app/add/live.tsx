import { useSyncExternalStore } from "react";
import type { Giving } from "@/core/when";

/** What is being said while the disc turns. Only the words that say it are drawn again, and not the whole screen. */
export function createLive() {
  let now: Giving | null = null;
  const all = new Set<() => void>();
  return {
    set(next: Giving | null) {
      now = next;
      for (const one of all) one();
    },
    get: () => now,
    watch(one: () => void) {
      all.add(one);
      return () => void all.delete(one);
    },
  };
}
export type Live = ReturnType<typeof createLive>;

export function Says({ live, says, children }: { live: Live; says(giving: Giving): string; children: string }) {
  const turning = useSyncExternalStore(live.watch, live.get, live.get);
  return turning ? says(turning) : children;
}
