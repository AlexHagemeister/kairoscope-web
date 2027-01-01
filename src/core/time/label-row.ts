// The one row of words on the ruler: which ticks are named, how large, and how strongly.
//
// Labels come in kinds, each between those of the kind before: the thousands, the hundreds, the tens, the even years, the
// odd ones, July, the quarters. A time belongs to the first kind it is part of, and says what that kind says, at every
// zoom. So no label ever changes its words. How large it is follows how far apart its kind stand (label-size.ts), and
// where that leaves no room beside an earlier kind, it is smaller or not there yet. Room is time over zoom, so none of
// this changes as one travels.

import { arrival, fitting, roomy, sizeOf, staying, strengthOf, swelling } from "./label-size";
import type { LabelKind, LabelMark } from "./label-kinds";
import { labelWidth } from "./labels";
import type { Moment } from "./moment";

export interface RulerLabel {
  readonly at: Moment;
  /** Px from the left edge of the screen to its middle, which is over its tick. */
  readonly x: number;
  readonly text: string;
  /** 1 is LABEL_PX of type. */
  readonly size: number;
  readonly opacity: number;
}

/** The least air between two labels. */
const GAP_PX = 6;
/** A word this far outside is off the screen. Those further out than the first are only there because they take room from it. */
const EDGE_PX = 90;
export const LABELS_REACH_PX = EDGE_PX + 130;
/** The share of half a label that has slid off when the last of it fades out. */
const GONE_BY = 0.45;

/** A label whose tick has left the screen fades as it slides off, so no stray piece of a word is left. */
function onScreen(x: number, width: number, wide: number): number {
  const past = Math.max(-x, x - width, 0);
  return Math.max(0, 1 - past / (wide / 2) / GONE_BY);
}

/** The room it needs goes by how many digits it has and not by which, so that running numbers keep one size. */
const roomFor = (text: string) => labelWidth(text.replace(/\d/g, "0"));

/** What a label says, and its own share of its strength at this zoom, where that is not all of it. */
export interface LabelText {
  readonly text: string;
  readonly share?: number;
}

interface Row<T, M> {
  /** From the longest apart to the shortest. */
  readonly present: readonly Present<T>[];
  /** The tier's ticks as far out as LABELS_REACH_PX. */
  marks(tier: T): { readonly mark: M; readonly x: number }[];
  label(tier: T, mark: M): LabelText;
  /** How strong a label of full size is. */
  readonly strength: number;
}

interface Present<T> {
  readonly kind: LabelKind<T, LabelMark>;
  /** Their size and strength where nothing is beside them. */
  readonly size: number;
  readonly strength: number;
  /** What a narrow screen and making way take from the size. A label is as strong as one without that. */
  readonly less: number;
}

/** The kinds there are at a zoom. Only their tiers need ticks as far out as LABELS_REACH_PX. */
export function kindsAt<T>(kinds: readonly LabelKind<T, LabelMark>[], secPerPx: number, width: number): Present<T>[] {
  const present: Present<T>[] = [];
  let before = Infinity;
  for (const kind of kinds) {
    const arrived = arrival(before / secPerPx, width);
    if (arrived === 0) break;
    before = kind.apart;
    const left = kind.leaves ? staying(kind.apart / secPerPx, width) : { size: 1, strength: 1 };
    const less = fitting(width) * left.size;
    if (less > 0) present.push({ kind, size: sizeOf(kind.apart / secPerPx) * swelling(arrived) * less, less, strength: arrived * left.strength });
  }
  return present;
}

export function labelRow<T, M extends LabelMark>({ present, marks, label, strength: full }: Row<T, M>, secPerPx: number, width: number): RulerLabel[] {
  const row: RulerLabel[] = [];
  const taken: { x: number; half: number }[] = [];
  const said = new Set<string>();
  for (const { kind, size: alone, less, strength: there } of present) {
    const clear = kind.apart / secPerPx - GAP_PX;
    const here: typeof taken = [];
    for (const { mark, x } of marks(kind.tier)) {
      if (kind.has && !kind.has(mark)) continue;
      const key = `${mark.at.day} ${mark.at.sec}`;
      if (said.has(key)) continue;
      said.add(key);
      const { text, share = 1 } = label(kind.tier, mark);
      const wide = roomFor(text);
      // Beside its own kind, and beside each that was there before.
      const most = Math.min(alone, clear / wide);
      let size = most;
      for (const other of taken) size = Math.min(size, (2 * (Math.abs(x - other.x) - GAP_PX - other.half)) / wide);
      if (size <= 0) continue;
      // Also while it is still too small to be seen, or those beside it would jump when it comes.
      here.push({ x, half: (wide * size) / 2 });
      const strength = strengthOf(most / less) * there * roomy(size / most);
      if (strength <= 0) continue;
      const opacity = strength * full * share * onScreen(x, width, wide * size);
      if (x > -EDGE_PX && x < width + EDGE_PX) row.push({ at: mark.at, x, text, size, opacity });
    }
    taken.push(...here);
  }
  return row.sort((a, b) => a.x - b.x);
}
