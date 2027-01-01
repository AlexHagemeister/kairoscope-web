// Takes the place of src/app/app/line/pictures.ts (build.mjs). Swift has every small copy on the phone. It reads one
// when it is first asked for, beside the main thread, so the first answer can be that there is none yet.

import { Picture } from "./recorder";

/** One that came a moment late comes in softly. */
const COMES_IN_MS = 250;
const known = new Map<string, { image: Picture; from: number }>();
const awaited = new Set<string>();

/** It is another one now, or none. */
export function forget(id: string) {
  known.delete(id);
  awaited.delete(id);
}

export const createPictures = () => ({
  hurry() {},
  want() {},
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
