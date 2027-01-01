// How large something is at a zoom. It is there as a speck, far off, and grows from the first bit of any zoom, as what
// one flies toward does. True scale is impossible: a name would be a speck and then a wall within a few swipes. So size
// follows the zoom at a share of its rate, the same for everything, and things grow and shrink together.
//
// The zoom decides, and how far out the thing came in. So the same zoom is the same size coming and going, and nothing
// moves by itself. Of what fills the screen at a zoom, half came in within the last factor of 2. That is why few ever
// reach their largest size, and why a thing cannot take long to be large enough to read.

import type { Window } from "./lanes";
import type { Item } from "./prepare";
import { FADE_ZOOM, FIRST_RATE, HANGING_FIRST_RATE, INSIDE_SCREENS, LARGEST, LARGEST_PICTURE_NAME, LARGEST_SPAN, LAST_RATE, OWN_SWELLS_FROM, PASS_RATE, PASS_ZOOM, PHONE_PX, SMALLEST, SMALLEST_HANGING, SWELL_ZOOM, SWELLS_FROM, THINS_LATE } from "./tuning";

/** What something grows from and to, before one goes through it, and the share of its smallest at which it begins. */
export interface Sizes {
  readonly least: number;
  readonly most: number;
  readonly begins: number;
  /** At which it grows at first. */
  readonly rate: number;
}
const HISTORY = { least: SMALLEST, begins: SWELLS_FROM, rate: FIRST_RATE };
const SIZES = {
  own: { moment: { least: SMALLEST_HANGING, begins: OWN_SWELLS_FROM, rate: HANGING_FIRST_RATE, most: LARGEST }, span: { ...HISTORY, begins: OWN_SWELLS_FROM, most: LARGEST_SPAN } },
  history: { moment: { ...HISTORY, most: LARGEST }, span: { ...HISTORY, most: LARGEST_SPAN } },
};
export const sizesOf = ({ kind, timing }: Item): Sizes => SIZES[kind][timing.end === null ? "moment" : "span"];
export const UNDER_PICTURES: Sizes = { ...HISTORY, most: LARGEST_PICTURE_NAME };

/** The zooming it takes to grow to `most`, as a natural log. The rate goes evenly from the first to the last, and there it is as large as it gets. */
export const growsFor = ({ least, most, rate }: Sizes) => (2 * Math.log(most / least)) / (rate + LAST_RATE);

/** The longest that can be spread over. Slower, and it seems to stand still. */
export const slowestFor = ({ least, most }: Sizes) => Math.log(most / least) / LAST_RATE;

/**
 * The size that lanes keep room for, of what comes in at the zoom `from`. It grows more slowly than the room between things
 * does, so what once stands apart stays apart closer in. While it swells it is smaller, and that grows faster.
 */
export function fittedAt(zoom: number, from: number, sizes: Sizes, whole = growsFor(sizes)): number {
  const { least, most } = sizes;
  if (zoom >= from) return least;
  const gone = Math.min(whole, Math.log(from / zoom));
  // Over a longer way it grows more slowly, and more evenly, and so is never larger than on the usual one.
  const mean = Math.log(most / least) / whole;
  const last = Math.min(LAST_RATE, mean);
  return least * Math.exp(gone * (2 * mean - last - ((mean - last) * gone) / whole));
}

/**
 * The zoom from which one goes through a stretch of time, `length` seconds long, that comes in at `widest` and is gone at
 * `closest`: it is wider than a phone held upright by then, and swells and thins out until it is behind. One that comes in later than
 * that has come in full first. 0 for one that is not left that way.
 */
export function passesFrom({ closest, widest }: Window, length: number): number {
  const from = Math.min(closest * PASS_ZOOM, length / (INSIDE_SCREENS * PHONE_PX), widest / SWELL_ZOOM);
  return from >= closest * FADE_ZOOM ? from : 0;
}

/** Runs for every entry in every frame, and nearly all are past one end of the fade or the other. */
export const ramp = (ratio: number) => (ratio <= 1 ? 0 : ratio >= FADE_ZOOM ? 1 : Math.log(ratio) / Math.log(FADE_ZOOM));

/** How strong it is on its way out, closer in. Where one goes through it from `passes` on, it goes late, so that one sees it swell and not fade out. */
export const stays = (zoom: number, closest: number, passes: number) =>
  passes === 0 ? ramp(zoom / closest) : zoom >= passes ? 1 : zoom <= closest ? 0 : 1 - (Math.log(passes / zoom) / Math.log(passes / closest)) ** THINS_LATE;

/** What it is multiplied by while it swells out of the line, `share` of the way in. */
export const swelling = (share: number, { begins }: Sizes) => begins + (1 - begins) * share;

/** What it is multiplied by while one goes through it. */
function passing(zoom: number, passes: number): number {
  const gone = Math.log(passes / zoom);
  return Math.exp(gone * (LAST_RATE + ((PASS_RATE - LAST_RATE) * gone) / (2 * Math.log(PASS_ZOOM))));
}

/** The most anything is ever drawn at, just before one has gone through it. */
export const LARGEST_OF_ALL = LARGEST * passing(1, PASS_ZOOM);

/**
 * Its size as it is drawn. From `passes` on one goes through it, and it grows past its most. Of a stretch of time the growing
 * is spread over all the way to `until`, where that is further than usual.
 */
export function sizeAt(zoom: number, from: number, sizes: Sizes, { passes, until }: { readonly passes: number; readonly until: number }): number {
  const usual = growsFor(sizes);
  const size = fittedAt(Math.max(zoom, passes), from, sizes, until > 0 ? Math.max(usual, Math.min(slowestFor(sizes), Math.log(from / until))) : usual)
    * swelling(Math.min(1, Math.max(0, Math.log(from / zoom) / Math.log(SWELL_ZOOM))), sizes);
  return zoom < passes ? size * passing(zoom, passes) : size;
}
