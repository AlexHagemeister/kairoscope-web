// Times so long ago that they are counted back from now: which years "66 million years ago" and "60–70
// million years ago" stand for. The disc has a mark for each and writes the words, and the field reads them.

import { BIG_BANG, type GivenDate } from "../time";
import { bigNumber, grouped, MILLION } from "../time/numbers";
import { civilFromDays, inYears } from "./build";

/** Years that stand under one mark. `count` is for those counted back from now. */
export interface Years {
  first: number;
  last: number;
  count?: number;
  next?: number;
}

const BEGINS = civilFromDays(BIG_BANG.day).year;
/** The last figure there is a mark for. */
const EDGE = 13.8e9;
const size = (count: number) => 10 ** Math.floor(Math.log10(count) + 1e-9);

/** The years from halfway to the count before, up to halfway to the `next` one, in counts of two figures. */
function yearsBack(count: number, next: number | undefined, year: number): Years {
  // The one before is closer below a power of ten.
  const edge = (count: number) => Math.round(count - size(count) / (count === size(count) ? 200 : 20));
  return { first: next === undefined ? BEGINS : year - edge(next) + 1, last: Math.min(0, year - edge(count)), count, next: next ?? EDGE };
}

/** Oldest first. The 60 of the outer ring holds all that the inner one's 60 to 69 do, and 66 is what rounds to it. */
export function deepYears(figures: 1 | 2, year: number): Years[] {
  const counts: number[] = [];
  for (let k = 3; k <= 9; k++) for (let m = 10; m < 100; m += figures === 1 ? 10 : 1) counts.push(m * 10 ** (k - 1));
  counts.push(...(figures === 1 ? [10e9, 12e9, 13e9] : [10e9, 11e9, 12e9, 13e9, EDGE]));
  return counts.map((count, i) => yearsBack(count, counts[i + 1], year)).filter(({ first, last }) => first <= last).reverse();
}

export const large = (count: number) => (count < MILLION ? grouped.format(count) : bigNumber(count));

/** "60–70 million", "900,000 to 1 million". */
export function fromTo(count: number, next: number): string {
  const [[one, unit = ""], [two, other = ""]] = [large(count).split(" "), large(next).split(" ")];
  return unit === other ? `${one}–${two}${unit && ` ${unit}`}` : `${large(count)} to ${large(next)}`;
}

const UNITS = { "": 1, thousand: 1e3, million: 1e6, billion: 1e9 };
// "A million years ago" is a way to say long ago, and nobody counted.
const NUMBER = "(\\d[\\d,]*(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)";
const UNIT = "( thousand| million| billion)?";
const AGO = new RegExp(`^(?:(?:about|around|roughly|like|some) )?${NUMBER}${UNIT}(?: ?(?:–|—|-| to ) ?${NUMBER}${UNIT})? years ago$`, "i");
const WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** "60–70 million years ago", from one count to another. */
export const isBetween = ({ said }: GivenDate) => said !== undefined && AGO.exec(said)?.[3] !== undefined;

/** "About 66 million years ago", as the loose years around it, or null. From a thousand years on: before that the years have names. */
export function readDeep(text: string, year: number): GivenDate | null {
  const m = AGO.exec(text);
  if (!m) return null;
  const count = (digits: string, unit = "") => {
    const word = digits.toLowerCase();
    return Math.round((/^\d/.test(word) ? Number(word.replaceAll(",", "")) : WORDS.indexOf(word)) * UNITS[unit.trim().toLowerCase() as keyof typeof UNITS]);
  };
  // "3 to 4 million", but "900,000 to 1 million".
  const one = count(m[1], m[2] ?? (m[3] && !/\d{4}|,/.test(m[1]) ? m[4] : ""));
  const two = m[3] === undefined ? null : count(m[3], m[4]);
  if (one < 1000 || (two !== null && two <= one)) return null;
  let years: Years;
  if (two !== null) years = yearsBack(one, two >= EDGE ? undefined : two, year);
  else {
    const mark = deepYears(2, year).find((mark) => mark.count === one);
    // More figures than a mark has: as close as they put it.
    let unit = size(one) / 10;
    while (one % unit !== 0) unit /= 10;
    years = mark ?? { first: year - Math.round(one + unit / 2) + 1, last: year - Math.round(one - unit / 2) };
  }
  const first = Math.max(BEGINS, years.first);
  return first <= years.last ? inYears(first, years.last - first + 1, text) : null;
}
