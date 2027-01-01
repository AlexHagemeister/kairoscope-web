// How large the words on the ruler are at a zoom. They come in small between the ones already there, grow as one goes
// closer, and shrink away as one draws back. Only the zoom decides: how far apart their kind stand on the screen, in px.
// It is the law of the names on the line (layout/size.ts), at about the same share of the zoom.

/** What a size of 1 is, in px of type. */
export const LABEL_PX = 15;

/** A label whose kind stand this far apart has SMALL for its size. That is as close as any come in. */
const CLOSE_PX = 36;
const SMALL = 0.58;
/** As large as they get, from this far apart on. Larger, and the words of a person's spans over them have less air. */
const FAR_PX = 1000;
const LARGE = 1.1;
/** How much of the zoom a size takes on at CLOSE_PX. It eases to what is left over at FAR_PX, about a tenth of that. */
const FIRST_RATE = 0.34;

const WAY = Math.log(FAR_PX / CLOSE_PX);
const LAST_RATE = (2 * Math.log(LARGE / SMALL)) / WAY - FIRST_RATE;

/** The size of a label whose kind stand `apart` px from each other. */
export function sizeOf(apart: number): number {
  const gone = Math.min(WAY, Math.log(apart / CLOSE_PX));
  return SMALL * Math.exp(gone * FIRST_RATE - (Math.max(0, gone) ** 2 * (FIRST_RATE - LAST_RATE)) / (2 * WAY));
}

/** New ones come in while the kind before theirs goes from the first of these to the second, in px apart, on a phone held upright. That is as late as they can, since two that can be read have to fit there. */
const COMES_PX = [145, 200] as const;
const UPRIGHT_PX = 390;
/** Wider, there is room for two later too, and fewer are calmer. As many times later as it is wider, within these. */
const LATER = [0.8, 1.6] as const;
/** The share of its size at which one comes in. */
const SWELLS_FROM = 0.72;

/** How far in a label is, 0 to 1, by how far apart those before it stand on a screen this wide. */
export function arrival(before: number, width: number): number {
  const later = Math.min(LATER[1], Math.max(LATER[0], width / UPRIGHT_PX));
  return Math.min(1, Math.max(0, Math.log(before / later / COMES_PX[0]) / Math.log(COMES_PX[1] / COMES_PX[0])));
}
export const swelling = (arrived: number) => SWELLS_FROM + (1 - SWELLS_FROM) * arrived;

/** From this size on a label can be read, 7.5 px of type. At the first it is a speck, and not there yet. */
export const READABLE = 0.5;
const SPECK = 0.36;
/** How strong the smallest that can be read is, beside one of full strength, and the size from which it has all of it. */
const FAINTEST = 0.65;
const STRONG = 0.95;

const between = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)));

/** How strong a label of this size is, 0 to 1: nothing while it is too small to read, and then the larger, the stronger. */
export const strengthOf = (size: number) => FAINTEST * between(size, SPECK, READABLE) + (1 - FAINTEST) * between(size, READABLE, STRONG);
