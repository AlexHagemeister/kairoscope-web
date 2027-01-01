// Takes the place of src/app/app/line/pictures.ts (build.mjs). There is nothing to load: Swift has every small copy.

import { Picture } from "./recorder";

const known = new Map<string, Picture>();

/** It is another one now, or none. */
export const forget = (id: string) => void known.delete(id);

export const createPictures = () => ({
  hurry() {},
  want() {},
  get(id: string) {
    let image = known.get(id);
    if (!image) {
      const [width, height] = native.sizeOf(id);
      if (width === 0) return undefined;
      known.set(id, (image = new Picture(id, width, height)));
    }
    return { image, strength: 1 };
  },
  setLoad() {},
  clear() {},
});
