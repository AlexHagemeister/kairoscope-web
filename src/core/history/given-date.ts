// A stand-in for the real type and validator in src/core/time, which is being
// built on its own branch. Delete this file once that has merged.

export interface PartialDate {
  /** Astronomical: 0 is 1 BC, -1 is 2 BC. */
  year: number;
  month?: number;
  day?: number;
}

export interface GivenDate {
  v: 1;
  from: PartialDate;
  /** Inclusive. Present only for a range. */
  to?: PartialDate;
  about: boolean;
  said?: string;
}

const MAX_SAID = 200;

function isPartialDate(d: unknown): d is PartialDate {
  if (typeof d !== "object" || d === null) return false;
  if (Object.keys(d).some((k) => !["year", "month", "day"].includes(k))) return false;
  const { year, month, day } = d as Partial<PartialDate>;
  if (!Number.isInteger(year)) return false;
  if (month === undefined) return day === undefined;
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (day === undefined) return true;
  const leap = year! % 4 === 0 && (year! % 100 !== 0 || year! % 400 === 0);
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return Number.isInteger(day) && day >= 1 && day <= lengths[month - 1]!;
}

/** Earliest and latest day a date can mean, as a sortable triple. */
const first = (d: PartialDate) => [d.year, d.month ?? 1, d.day ?? 1] as const;
const last = (d: PartialDate) => [d.year, d.month ?? 12, d.day ?? 31] as const;

function compare(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

export function isGivenDate(g: unknown): g is GivenDate {
  if (typeof g !== "object" || g === null) return false;
  if (Object.keys(g).some((k) => !["v", "from", "to", "about", "said"].includes(k))) return false;
  const { v, from, to, about, said } = g as Partial<GivenDate>;
  if (v !== 1 || typeof about !== "boolean" || !isPartialDate(from)) return false;
  if (said !== undefined && (typeof said !== "string" || !said || said.length > MAX_SAID)) return false;
  if (to === undefined) return true;
  return isPartialDate(to) && compare(first(from), last(to)) <= 0;
}
