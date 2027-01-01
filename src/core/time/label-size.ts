// How large the words on the ruler are at a zoom. They come in small between the ones already there, grow as one goes
// closer, and shrink away as one draws back. Only the zoom decides: how far apart their kind stand on the screen, in px.
// It is the law of the names on the line (layout/size.ts), at about the same share of the zoom.

/** What a size of 1 is, in px of type. */
export const LABEL_PX = 15;

/** A label whose kind stand this far apart has SMALL for its size. Closer, they are smaller still. */
const CLOSE_PX = 36;
const SMALL = 0.58;
/** As large as they get, from this far apart on. Larger, and long numbers leave no room for those between them. */
const FAR_PX = 1000;
const LARGE = 1;
/** How much of the zoom a size takes on at CLOSE_PX. It eases to what is left over at FAR_PX, about a tenth of that. */
const FIRST_RATE = 0.3;

const WAY = Math.log(FAR_PX / CLOSE_PX);
const LAST_RATE = (2 * Math.log(LARGE / SMALL)) / WAY - FIRST_RATE;

/** The size of a label whose kind stand `apart` px from each other. */
export function sizeOf(apart: number): number {
  const gone = Math.min(WAY, Math.log(apart / CLOSE_PX));
  return SMALL * Math.exp(gone * FIRST_RATE - (Math.max(0, gone) ** 2 * (FIRST_RATE - LAST_RATE)) / (2 * WAY));
}

/**
 * New ones come in while those before them go from the first of these to the second, in shares of the screen's width. They
 * begin small and faint and take about a third of zoom over it, so that one is seen to grow. Halfway, at half of the width,
 * they can be read. That is as late as can be: two that can be read have to fit wherever one looks.
 */
const COMES = [0.41, 0.56] as const;
/** Wider than this there is room for two later too, and it counts as this wide. */
const WIDE_PX = 624;
export const screenful = (width: number) => Math.min(width, WIDE_PX);
/** On a screen narrower than this all are smaller by as much, or long words would have no room beside each other. */
const NARROW_PX = 360;
export const fitting = (width: number) => Math.min(1, width / NARROW_PX);
/** The share of its size at which one comes in. */
const SWELLS_FROM = 0.7;

const between = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)));

/** How far `apart` is on its way between two shares of a screen this wide, 0 to 1, in even steps of zoom. */
const share = (apart: number, width: number, from: number, to: number) => between(Math.log(apart / screenful(width) / from), 0, Math.log(to / from));

/** How far in a label is, 0 to 1, by how far apart those before it stand on a screen this wide. */
export const arrival = (before: number, width: number) => share(before, width, ...COMES);
export const swelling = (arrived: number) => SWELLS_FROM + (1 - SWELLS_FROM) * arrived;

/**
 * One that makes way fades and shrinks over the same stretch. It can be read until those can that take its place. What is
 * left of its size once nobody sees it goes little by little, so that long words beside it do not jump into their room. Its
 * place has to be free when it comes back with a later kind, which is at the earliest half as far again.
 */
const FADES = [0.445, 0.56] as const;
const GONE = 1.5 * COMES[0];
export function staying(apart: number, width: number): { size: number; strength: number } {
  return { size: 1 - share(apart, width, COMES[0], GONE) ** 1.3, strength: 1 - share(apart, width, ...FADES) };
}

/** From this size on a label can be read, 8.3 px of type. */
export const READABLE = 0.55;
/** At the first of these sizes a label has no strength, at the second LESSER of it, and at the third all. */
const STRENGTHENS = [0.2, 0.6, 0.95] as const;
const LESSER = 0.8;

/** How strong a label of this size is, 0 to 1. The larger, the stronger. */
export function strengthOf(size: number): number {
  const [none, most, all] = STRENGTHENS;
  return LESSER * between(size, none, most) + (1 - LESSER) * between(size, most, all);
}

/** One that a larger label leaves too little room is fainter by this much, by the share it has of the size it would have alone. So it gives way to one further out. */
export const roomy = (part: number) => between(part, 0.3, 1);
