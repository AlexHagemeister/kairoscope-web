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

/**
 * New ones come in while those before them go from the first of these to the second, in shares of the screen's width. That
 * is as late as they can, and so there are as few as can be: two that can be read have to fit wherever one looks.
 */
const COMES = [0.47, 0.525] as const;
/** Wider than this there is room for two later too, and it counts as this wide. */
const WIDE_PX = 624;
export const screenful = (width: number) => Math.min(width, WIDE_PX);
/** On a screen narrower than this all are smaller by as much, or long words would have no room beside each other. */
const NARROW_PX = 360;
export const fitting = (width: number) => Math.min(1, width / NARROW_PX);
/** The share of its size at which one comes in. */
const SWELLS_FROM = 0.72;

const between = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)));

/** How far `apart` is on its way between two shares of a screen this wide, 0 to 1, in even steps of zoom. */
const share = (apart: number, width: number, from: number, to: number) => between(Math.log(apart / screenful(width) / from), 0, Math.log(to / from));

/** How far in a label is, 0 to 1, by how far apart those before it stand on a screen this wide. */
export const arrival = (before: number, width: number) => share(before, width, ...COMES);
export const swelling = (arrived: number) => SWELLS_FROM + (1 - SWELLS_FROM) * arrived;

/**
 * One that makes way for those that take its place fades and shrinks as they come, and can be read until they can. The last
 * of its size goes after nobody sees it, little by little, so that long words beside it do not jump into their room.
 */
const FADES = [0.49, 0.575] as const;
const GONE = 0.66;
export function staying(apart: number, width: number): { size: number; strength: number } {
  return { size: 1 - share(apart, width, COMES[0], GONE) ** 1.3, strength: 1 - share(apart, width, ...FADES) };
}

/** From this size on a label can be read, 8.3 px of type. At the first it is a speck, and not there. Between them it is there soon. */
export const READABLE = 0.55;
const SPECK = 0.44;
/** How strong the smallest that can be read is, beside one of full strength, and the size from which it has all of it. */
const FAINTEST = 0.65;
const STRONG = 0.95;

/** How strong a label of this size is, 0 to 1: nothing while it is too small to read, and then the larger, the stronger. */
export const strengthOf = (size: number) => FAINTEST * between(size, SPECK, READABLE) + (1 - FAINTEST) * between(size, READABLE, STRONG);

/** One that a larger label leaves too little room is faint, and has all its strength at the size it would have alone. So it gives way to one further out. */
export const roomy = (part: number) => between(part, 0.5, 1);
