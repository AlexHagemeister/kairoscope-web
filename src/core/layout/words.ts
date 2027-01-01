// How a name is written where it stands: on one line, or broken between its words onto a second. It is decided once, when the
// layout is prepared, by the name and the room, so a name never breaks elsewhere while someone looks at it.

import { LEAST_NARROWER, LINE_PX, MAX_LINE_PX, MAX_LINES, MAX_NAME_PX, MAX_PICTURE_NAME_PX, MAX_SHARED_NAME_PX, SIDEWAYS_NAME_PX, SIDEWAYS_SHARED_NAME_PX, WRAPS_PX } from "./tuning";

/** The width in px of a text as names are drawn. */
export type Measure = (text: string) => number;

/** A name as it is drawn. */
export interface Words {
  /** Cut short if it is long, with "\n" between its lines. */
  readonly text: string;
  /** Of each of its lines, at a size of 1. */
  readonly widths: readonly number[];
  /** Of the widest. */
  readonly nameWidth: number;
}

/** A name somewhere on the screen: all its lines are in one box. */
export interface Written {
  readonly text: string;
  readonly widths: readonly number[];
  readonly left: number;
  /** At its size. */
  readonly width: number;
  /** The baseline of its first line. */
  readonly y: number;
  /** Of its letters, as a share of what they are elsewhere. */
  readonly size: number;
  /** How its lines stand in the box: 0.5 is centered. It goes to 0 or 1 as the name moves in from the edge of the screen, so that what it belongs to is always over the first line. */
  readonly align: number;
}

/** The baseline of the last line. */
export const footOf = ({ y, widths, size }: Pick<Written, "y" | "widths" | "size">) => y + (widths.length - 1) * LINE_PX * size;

/** Where each line goes, for whoever draws them. */
export const linesOf = ({ text, widths, left, width, y, size, align }: Written) =>
  (widths.length === 1 ? [text] : text.split("\n")).map((line, i) => ({ text: line, left: left + (width - widths[i] * size) * align, y: y + i * LINE_PX * size }));

/** How a name in a box stands to what is at `x`. */
export const alignTo = (x: number, left: number, width: number) => (width === 0 ? 0.5 : Math.min(1, Math.max(0, (x - left) / width)));

const wordsOf = (lines: readonly string[], measure: Measure): Words => {
  const widths = lines.map(measure);
  return { text: lines.join("\n"), widths, nameWidth: Math.max(...widths) };
};

let letters: Intl.Segmenter | undefined;
let words: Intl.Segmenter | undefined;

/** One line, cut to fit, with "…". */
export function fit(name: string, measure: Measure, most: number): Words {
  return wordsOf([measure(name) <= most ? name : cut(name, measure, most)], measure);
}

function cut(name: string, measure: Measure, most: number): string {
  // Letters as a person sees them: an emoji made of several parts stays whole.
  const all = Array.from((letters ??= new Intl.Segmenter()).segment(name), ({ segment }) => segment);
  const first = (length: number) => `${all.slice(0, length).join("").trimEnd()}…`;
  let low = 0;
  let high = all.length;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (measure(first(middle)) <= most) low = middle;
    else high = middle;
  }
  return first(low);
}

/** Scripts that are written without spaces between their words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** What never begins a line, and what never ends one. */
const CLOSES = /^[\p{Pe}\p{Pf}\p{Po}\p{Mn}ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々〜]/u;
const OPENS = /[\p{Ps}\p{Pi}]$/u;
/** A space that may be a line's end. The one that says it must not is none. */
const SPACE = /[^\S\u00a0\u202f\u2060]$/u;

/** Where a new line can begin in a name, as places in it. */
function breaksIn(name: string): number[] {
  if (!UNSPACED.test(name)) return Array.from(name.matchAll(/[^\S\u00a0\u202f]+(?=\S)/gu), ({ index, 0: space }) => index + space.length);
  const places: number[] = [];
  let before = "";
  for (const { segment, index } of (words ??= new Intl.Segmenter(undefined, { granularity: "word" })).segment(name)) {
    if (index > 0 && segment.trim() && (SPACE.test(before) || ((UNSPACED.test(before) || UNSPACED.test(segment)) && !CLOSES.test(segment) && !OPENS.test(before)))) places.push(index);
    before = segment;
  }
  return places;
}

/**
 * A name on as many lines as it needs, up to MAX_LINES, about equally wide. It keeps the lines it was given if they fit. What does not
 * fit ends in "…", and so does one word that is too long for a line.
 */
export function wrap(name: string, measure: Measure): Words {
  const given = name.split("\n").map((line) => line.trim()).filter(Boolean);
  if (given.length > 1 && given.length <= MAX_LINES && given.every((line) => measure(line) <= MAX_LINE_PX)) return wordsOf(given, measure);
  const flat = given.join(" ");
  const whole = measure(flat);
  if (whole <= WRAPS_PX) return wordsOf([flat], measure);
  const breaks = breaksIn(flat);
  const part = (from: number, to?: number) => flat.slice(from, to).trimEnd();
  /** As full as each line can be, from the first on, in lines of `most`. */
  const fill = (most: number, count: number): string[] => {
    const lines: string[] = [];
    let from = 0;
    while (lines.length < count - 1 && measure(part(from)) > most) {
      const to = breaks.findLast((at) => at > from && at <= from + LONGEST_LINE && measure(part(from, at)) <= most);
      if (to === undefined) break;
      lines.push(part(from, to));
      from = to;
    }
    return [...lines, part(from)];
  };
  const fits = (lines: readonly string[], most: number) => lines.every((line) => measure(line) <= most);
  for (let count = 2; count <= MAX_LINES; count++) {
    if (!fits(fill(MAX_LINE_PX, count), MAX_LINE_PX)) continue;
    // The narrowest box that holds it on so many lines, and there they are about even.
    let [low, high] = [whole / count, MAX_LINE_PX];
    while (high - low > 1) {
      const middle = (low + high) / 2;
      if (fits(fill(middle, count), middle)) high = middle;
      else low = middle;
    }
    const lines = fill(high, count);
    // One short word and a long one are no narrower for it.
    return wordsOf(whole <= MAX_LINE_PX && Math.max(...lines.map(measure)) > whole * LEAST_NARROWER ? [flat] : lines, measure);
  }
  if (whole <= MAX_LINE_PX) return wordsOf([flat], measure);
  const lines = fill(MAX_LINE_PX, MAX_LINES);
  return wordsOf(lines.map((line) => (measure(line) <= MAX_LINE_PX ? line : cut(line, measure, MAX_LINE_PX))), measure);
}
/** No line has more letters than this, so that the words of a long text are not all measured. */
const LONGEST_LINE = 80;

/** A name that speaks for others too. How many it speaks for is never cut: where there can be two lines, and it is not short, that is the second. Where there is one, the name has `onOneLine` px of it. */
export function wrapShared(name: string, others: number, measure: Measure, onOneLine: number | null): Words {
  const digits = String(others).length * measure("0");
  const flat = name.replace(/\s+/g, " ").trim();
  const one = fit(flat, measure, onOneLine ?? MAX_LINE_PX);
  const nameWidth = one.nameWidth + measure(AND_MORE) + digits;
  if (onOneLine !== null || nameWidth <= WRAPS_PX) return { text: `${one.text} and ${others} more`, widths: [nameWidth], nameWidth };
  const widths = [one.nameWidth, measure(AND_MORE.trimStart()) + digits];
  return { text: `${one.text}\nand ${others} more`, widths, nameWidth: Math.max(...widths) };
}
/** Around the number of others. */
const AND_MORE = " and  more";

/**
 * Every width `prepare` will ask `measure` for. With these it can run where there is no screen to
 * measure on.
 */
export function widthsOf(names: Iterable<string>, measure: Measure): Map<string, number> {
  const widths = new Map<string, number>();
  const record: Measure = (text) => {
    const width = widths.get(text) ?? measure(text);
    widths.set(text, width);
    return width;
  };
  record("0");
  for (const name of names) {
    for (const most of [MAX_NAME_PX, MAX_PICTURE_NAME_PX, SIDEWAYS_NAME_PX]) fit(name, record, most);
    wrap(name, record);
    for (const most of [MAX_SHARED_NAME_PX, SIDEWAYS_SHARED_NAME_PX, null]) wrapShared(name, 1, record, most);
  }
  return widths;
}
