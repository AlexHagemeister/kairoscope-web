// The small pictures the line draws. Each is a photo's small copy, drawn once at the size it has there.
// The album lets go of small copies when there are many, and these are few enough KB to stay.

import { MOST_PICTURE_PX } from "@/core/layout";

/** Seen for this long before it is asked for: zooming past a photo is not looking at it. */
const LINGER_MS = 200;
const MOST_AT_ONCE = 6;
/** After a failure, doubling up to the second. */
const AGAIN_MS = 4_000;
const MOST_AGAIN_MS = 60_000;
/** The tallest one on the line, on the sharpest canvas that the line draws on (instrument.ts). */
const TALL_PX = 2 * MOST_PICTURE_PX;
/** At most 145 KB each, so 35 MB together. One let go is drawn again from the album's copy, and usually not loaded again. */
const MOST_HELD = 240;
const ARRIVES_MS = 350;
/** One brighter than this on the whole, 0 to 1, is held down to it, or a page of paper would outshine the dot. */
const BRIGHTEST = 0.72;

export interface Shown {
  image: HTMLCanvasElement;
  /** 0 to 1, as it comes in over its empty frame. */
  strength: number;
}

/** An address on this page for a photo's small copy. */
export type LoadPicture = (id: string) => Promise<string>;

export function createPictures() {
  let load: LoadPicture | null = null;
  /** Goes up with every person, so nothing on its way for one is let in for the next. */
  let visit = 0;
  const held = new Map<string, { image: HTMLCanvasElement; ratio: number; since: number }>();
  /** Of a photo on its way the shape can turn out later, and then it is drawn anew. */
  const has = (id: string, ratio: number) => Math.abs((held.get(id)?.ratio ?? Infinity) / ratio - 1) < 0.01;
  const busy = new Set<string>();
  const failed = new Map<string, { times: number; until: number }>();
  /** What is on the screen, and since when. */
  let seen = new Map<string, number>();

  async function bring(id: string, ratio: number, from: LoadPicture) {
    const mine = visit;
    busy.add(id);
    try {
      const image = await drawSmall(await from(id), ratio);
      if (mine !== visit) return letGo(image);
      failed.delete(id);
      const old = held.get(id);
      if (old) letGo(old.image);
      held.set(id, { image, ratio, since: old?.since ?? performance.now() });
      for (const old of held.keys()) {
        if (held.size <= MOST_HELD) break;
        if (seen.has(old)) continue;
        letGo(held.get(old)!.image);
        held.delete(old);
      }
    } catch {
      if (mine !== visit) return;
      const times = (failed.get(id)?.times ?? 0) + 1;
      failed.set(id, { times, until: performance.now() + Math.min(MOST_AGAIN_MS, AGAIN_MS * 2 ** (times - 1)) });
    } finally {
      if (mine === visit) busy.delete(id);
    }
  }

  return {
    /** These are about to be looked at together, so they do not wait their turn. */
    hurry(ones: Iterable<{ id: string; ratio: number }>) {
      const now = performance.now();
      for (const { id, ratio } of ones) {
        if (load && !has(id, ratio) && !busy.has(id) && now >= (failed.get(id)?.until ?? 0)) void bring(id, ratio, load);
      }
    },
    /** What to draw now, and what to load before long. Call it in every frame. */
    want(pictures: Iterable<{ id: string; ratio: number }>, time: number) {
      const now = new Map<string, number>();
      for (const { id, ratio } of pictures) {
        const since = seen.get(id) ?? time;
        now.set(id, since);
        if (!load || has(id, ratio) || busy.has(id) || busy.size >= MOST_AT_ONCE) continue;
        if (time - since >= LINGER_MS && time >= (failed.get(id)?.until ?? 0)) void bring(id, ratio, load);
      }
      seen = now;
    },
    get(id: string): Shown | undefined {
      const one = held.get(id);
      return one && { image: one.image, strength: Math.min(1, (performance.now() - one.since) / ARRIVES_MS) };
    },
    setLoad(next: LoadPicture | null) {
      load = next;
    },
    /** Someone else is here, or nobody: every picture goes at once. */
    clear() {
      visit++;
      for (const { image } of held.values()) letGo(image);
      held.clear();
      busy.clear();
      failed.clear();
      seen = new Map();
      load = null;
    },
  };
}

/** Safari holds on to a canvas's memory until it is made small. */
const letGo = (image: HTMLCanvasElement) => void (image.width = image.height = 0);

async function drawSmall(url: string, ratio: number): Promise<HTMLCanvasElement> {
  const photo = new Image();
  await new Promise((resolve, reject) => {
    photo.onload = resolve;
    photo.onerror = reject;
    photo.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.height = TALL_PX;
  canvas.width = Math.round(TALL_PX * ratio);
  const ctx = canvas.getContext("2d");
  const { naturalWidth, naturalHeight } = photo;
  if (!ctx || !naturalWidth || !naturalHeight) throw new Error("No picture");
  ctx.imageSmoothingQuality = "high";
  // Fills it, and what is too wide or too tall is cut off evenly.
  const scale = Math.max(canvas.width / naturalWidth, canvas.height / naturalHeight);
  const [width, height] = [naturalWidth * scale, naturalHeight * scale];
  ctx.drawImage(photo, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  const bright = brightnessOf(canvas);
  if (bright > BRIGHTEST) {
    ctx.globalAlpha = 1 - BRIGHTEST / bright;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

function brightnessOf(image: HTMLCanvasElement): number {
  const one = document.createElement("canvas");
  one.width = one.height = 8;
  const ctx = one.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, 8, 8);
  const { data } = ctx.getImageData(0, 0, 8, 8);
  return data.reduce((sum, value, i) => sum + (i % 4 === 3 ? 0 : value), 0) / (64 * 3 * 255);
}
