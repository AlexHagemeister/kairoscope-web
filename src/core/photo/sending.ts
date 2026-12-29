/**
 * When to go on sending photos, and when to stop. A lost connection comes back by itself, so it is
 * tried again, more and more slowly. A server or a storage that answers and says no is not asked
 * for long: each try can send a whole photo, and what is full stays full.
 */

/** Why a photo did not arrive: no answer came, or the answer was no. */
export type Miss = "silence" | "refusal";

/** What went wrong since the last photo arrived. */
export interface Pace {
  misses: number;
  refusals: number;
}
export const STEADY: Pace = { misses: 0, refusals: 0 };

/** One photo can be stuck by itself. When two miss in a row it is not the photo, and the others wait. */
const HOLDS_AFTER = 2;
/** And this many refusals in a row are an answer. */
const STOPS_AFTER = 3;

const AGAIN_MS = 15_000;
const MOST_AGAIN_MS = 60_000;

export const afterMiss = ({ misses, refusals }: Pace, miss: Miss): Pace =>
  ({ misses: misses + 1, refusals: refusals + (miss === "refusal" ? 1 : 0) });

/** Photos that have not been tried yet wait until one that failed gets through. */
export const holdsBack = ({ misses }: Pace) => misses >= HOLDS_AFTER;
/** Nothing more is sent until the person says so. */
export const givesUp = ({ refusals }: Pace) => refusals >= STOPS_AFTER;
/** How long until one photo looks whether it works again. Pass how many have looked already. */
export const againIn = (looks: number, firstMs = AGAIN_MS) => Math.min(firstMs * 2 ** looks, MOST_AGAIN_MS);
