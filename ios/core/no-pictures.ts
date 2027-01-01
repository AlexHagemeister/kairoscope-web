// Takes the place of src/app/app/line/pictures.ts (build.mjs). Swift has every small copy on the phone. It reads one
// when it is first asked for, beside the main thread, so the first answer can be that there is none yet.

import { Picture } from "./recorder";

/** One that came a moment late comes in softly. */
const COMES_IN_MS = 250;
const known = new Map<string, { image: Picture; from: number }>();
const awaited = new Set<string>();
/** What is on the screen. */
let seen = new Set<string>();

/** It is another one now, or none. */
export function forget(id: string) {
  known.delete(id);
  awaited.delete(id);
}

/** Down to `most`, those go that are off the screen, the ones that were on it longest ago first. Gives which. They are asked for again when they are seen. */
export function thin(most: number): string[] {
  const unseen = [...awaited, ...known.keys()].filter((id) => !seen.has(id));
  const gone = unseen.slice(0, Math.max(0, awaited.size + known.size - most));
  gone.forEach(forget);
  return gone;
}

export const createPictures = () => ({
  hurry() {},
  want(pictures: Iterable<{ id: string }>) {
    const now = new Set<string>();
    for (const { id } of pictures) now.add(id);
    for (const id of seen) {
      const one = known.get(id);
      if (now.has(id) || !one) continue;
      // It just left, so it is the last to go.
      known.delete(id);
      known.set(id, one);
    }
    seen = now;
  },
  get(id: string) {
    let one = known.get(id);
    if (!one) {
      const [width, height] = native.sizeOf(id);
      if (width === 0) {
        awaited.add(id);
        return undefined;
      }
      known.set(id, (one = { image: new Picture(id, width, height), from: awaited.delete(id) ? native.clock() : -Infinity }));
    }
    return { image: one.image, strength: Math.min(1, (native.clock() - one.from) / COMES_IN_MS) };
  },
  setLoad() {},
  clear() {},
});
