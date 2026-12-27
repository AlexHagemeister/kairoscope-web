// The ruler: which ticks show in a view, where, how strong, and what they say.
//
// Ported from draw() in the prototype (index.html), whose numbers Alex tuned by eye. What differs on
// purpose is listed in DESIGN.md, under "The tick system".

import { civilFromDays, daysFromCivil, type LocalTime } from "./civil";
import { clockTickLabel, deepTickLabel, monthTickLabel, yearLabel, YEAR_SECONDS } from "./labels";
import { add, compare, DAY_SECONDS, diffSeconds, latest, moment, type Moment } from "./moment";
import { toLocal, toMoment, type Zone } from "./zone";

/**
 * The Big Bang, 13.787 billion years ago, give or take 20 million (Planck 2018). The line starts
 * here, so travel stops here and no tick comes before it.
 */
export const BIG_BANG_YEARS_AGO = 13_787_000_000;
export const BIG_BANG_UNCERTAINTY_YEARS = 20_000_000;
export const BIG_BANG: Moment = moment(daysFromCivil(1 - BIG_BANG_YEARS_AGO, 1, 1), 0);

export interface View {
  /** The instant at the middle of the screen. */
  readonly center: Moment;
  /** Zoom: how many seconds one pixel covers. */
  readonly secPerPx: number;
  /** Screen width in px. */
  readonly width: number;
}

export interface Tick {
  readonly at: Moment;
  /** Px from the left edge of the screen. Ticks a little past either edge are included. */
  readonly x: number;
  /** 0 for the smallest live tier, 1 for the largest. Height and stroke follow it. */
  readonly rank: number;
  readonly opacity: number;
  /** False when a larger tick already stands here. Its label still shows: it names the same moment. */
  readonly drawn: boolean;
  /** In the one tier that carries labels. These draw brighter. */
  readonly labelTier: boolean;
  readonly label: string | null;
}

export interface Ruler {
  /** Largest tier first. */
  readonly ticks: readonly Tick[];
  /** The highest rank among the live tiers. The label row hangs below a tick this tall. */
  readonly topRank: number;
}

/** Half a tick's height in px: it reaches this far above and below the line. */
export function tickReach(rank: number, screenHeight: number): number {
  return 7 + rank * Math.min(65, screenHeight * 0.087);
}

// --- the ladder ---

type Tier = { readonly interval: number } & (
  | { readonly kind: "clock"; readonly ms: number }
  | { readonly kind: "days"; readonly days: number }
  | { readonly kind: "month" }
  | { readonly kind: "years"; readonly years: number }
);

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;

/** Smallest first. `interval` is the nominal length in seconds, and sets the spacing. */
const LADDER: readonly Tier[] = [
  ...[
    1, 5, 10, 50, 100, 500,
    SEC, 5 * SEC, 15 * SEC, 30 * SEC,
    MIN, 5 * MIN, 15 * MIN, 30 * MIN,
    HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR,
  ].map((ms) => ({ kind: "clock", ms, interval: ms / 1000 }) as const),
  { kind: "days", days: 1, interval: DAY_SECONDS },
  { kind: "days", days: 7, interval: 7 * DAY_SECONDS },
  { kind: "month", interval: 2_629_800 },
  ...[1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10].map(
    (years) => ({ kind: "years", years, interval: years * YEAR_SECONDS }) as const,
  ),
];

const CULL_PX = 7;
const FULL_PX = 20;
/** High, so a lone landmark like the one year boundary in a month view stays until it leaves. */
const MAX_SPACING_PX = 40_000;
const LABEL_SPACING_PX = 86;
/** A smaller tick within about 1.5 buckets of a larger one is not drawn. */
const BUCKET_PX = 3;
/** Past the edge, so a label slides off the screen instead of vanishing as its tick crosses. */
const EDGE_PX = 90;

// --- where each tier's ticks fall ---

interface Mark {
  at: Moment;
  /** Steps from the tier's zero. Labels that must thin out keep the round ones. */
  index: number;
  year?: number;
}

interface Segment extends Range {
  offset: number;
}
interface Range {
  from: Moment;
  to: Moment;
}

/** Splits a range wherever the zone's offset changes. */
function offsetSegments({ from, to }: Range, zone: Zone): Segment[] {
  const segments: Segment[] = [];
  let start = from;
  // Zones change on whole seconds, so looking only at those finds the exact change.
  let known = moment(from.day, Math.floor(from.sec));
  let offset = zone.offsetAt(known);
  while (compare(known, to) < 0) {
    const next = add(known, DAY_SECONDS);
    if (zone.offsetAt(next) !== offset) {
      let before = known;
      let after = next;
      while (diffSeconds(after, before) > 1) {
        const half = add(before, Math.floor(diffSeconds(after, before) / 2));
        if (zone.offsetAt(half) === offset) before = half;
        else after = half;
      }
      if (compare(after, to) >= 0) break;
      segments.push({ from: start, to: after, offset });
      start = after;
      offset = zone.offsetAt(after);
      known = after;
    } else {
      known = next;
    }
  }
  segments.push({ from: start, to, offset });
  return segments;
}

/** Clock ticks count from local midnight, in whole milliseconds so that none is lost to rounding. */
function* clockMarks(ms: number, segments: readonly Segment[], zone: Zone): Generator<Mark> {
  const perDay = (DAY_SECONDS * 1000) / ms;
  for (const segment of segments) {
    const start = add(segment.from, segment.offset);
    let day = start.day;
    let index = Math.ceil((start.sec * 1000) / ms);
    for (;;) {
      if (index >= perDay) {
        index -= perDay;
        day += 1;
      }
      const at = moment(day, (index * ms) / 1000 - segment.offset);
      if (compare(at, segment.to) >= 0) break;
      // Where clocks go back at midnight, midnight comes twice. Two hour ticks tell that truth, but
      // a coarser tier has no room for both, and keeps the first.
      // A place that moved across the date line lived a whole day twice, and there both fit.
      const sinceFirst = () => diffSeconds(at, toMoment(moment(day, (index * ms) / 1000), zone));
      if (ms <= HOUR || sinceFirst() === 0 || sinceFirst() >= ms / 1000) yield { at, index };
      index += 1;
    }
  }
}

/** Days and weeks. Weeks turn on Thursday, as in the prototype, which counts them from 1970-01-01. */
function* dayMarks(days: number, { from, to }: Range, zone: Zone): Generator<Mark> {
  for (let index = Math.floor(toLocal(from, zone).day / days); ; index++) {
    const at = toMoment({ day: index * days, sec: 0 }, zone);
    if (compare(at, to) > 0) return;
    yield { at, index };
  }
}

function* monthMarks({ from, to }: Range, zone: Zone): Generator<Mark> {
  const first = civilFromDays(toLocal(from, zone).day);
  for (let index = first.year * 12 + first.month - 1; ; index++) {
    const year = Math.floor(index / 12);
    const at = toMoment({ day: daysFromCivil(year, index - year * 12 + 1, 1), sec: 0 }, zone);
    if (compare(at, to) > 0) return;
    yield { at, index };
  }
}

/**
 * The year a tick stands on. There is no year zero between 1 BC and AD 1, so the round years are
 * AD 1000 = 1000 and 1000 BC = -999. The tick between them stands on 1 BC (year 0), as in the
 * prototype. Every larger tier's years are also years of each smaller one, so ticks nest.
 */
const tickYear = (index: number, step: number) => (index < 0 && step > 1 ? 1 + index * step : index * step);

function* yearMarks(step: number, { from, to }: Range, zone: Zone): Generator<Mark> {
  const first = civilFromDays(toLocal(from, zone).day).year;
  for (let index = Math.floor((first - 1) / step); ; index++) {
    const year = tickYear(index, step);
    const at = toMoment({ day: daysFromCivil(year, 1, 1), sec: 0 }, zone);
    if (compare(at, to) > 0) return;
    // Single years thin out by the number people read, and year 0 reads "1 BC".
    yield { at, index: step === 1 && year <= 0 ? 1 - year : index, year };
  }
}

function labelOf(tier: Tier, mark: Mark, local: LocalTime, locale: string): string {
  switch (tier.kind) {
    case "clock":
    case "days":
      return clockTickLabel(local, tier.interval, locale);
    case "month":
      return monthTickLabel(local, locale);
    case "years":
      return tier.years >= 1e6 ? deepTickLabel(mark.index, tier.years) : yearLabel(mark.year ?? 0);
  }
}

/**
 * Measured in Jost at 15 px, words run about 6.3 px a character and long numbers 7.7. The gap covers
 * the difference and leaves some air.
 */
const CHARACTER_PX = 7.2;
const LABEL_GAP_PX = 14;

/**
 * Long year labels ("66 million years ago") need more room than the label spacing gives. When they
 * would touch, only every second, fifth, or tenth tick keeps its label.
 */
function labelStride(labels: readonly string[], spacing: number): number {
  const longest = Math.max(0, ...labels.map((label) => label.length));
  const need = longest * CHARACTER_PX + LABEL_GAP_PX;
  return [1, 2, 5].find((stride) => stride * spacing >= need) ?? 10;
}

// --- the ruler ---

/** Every tick in a view, ready to draw. Pure: the same view, zone, and locale always give the same ruler. */
export function ticks(view: View, zone: Zone, locale: string): Ruler {
  const { center, secPerPx, width } = view;
  const half = (width / 2 + EDGE_PX) * secPerPx;
  const range: Range = { from: latest(add(center, -half), BIG_BANG), to: add(center, half) };
  const live = LADDER.filter(({ interval }) => {
    const spacing = interval / secPerPx;
    return spacing > CULL_PX && spacing < MAX_SPACING_PX;
  });
  const labelTier = live.find(({ interval }) => interval / secPerPx >= LABEL_SPACING_PX);
  const steps = Math.max(1, live.length - 1);
  let segments: Segment[] | undefined;

  const out: Tick[] = [];
  const occupied = new Set<number>();
  for (let i = live.length - 1; i >= 0; i--) {
    const tier = live[i];
    const spacing = tier.interval / secPerPx;
    const rank = i / steps;
    const opacity = Math.min(1, (spacing - CULL_PX) / (FULL_PX - CULL_PX)) * (0.35 + 0.65 * rank);

    let marks: Iterable<Mark>;
    if (tier.kind === "clock") marks = clockMarks(tier.ms, (segments ??= offsetSegments(range, zone)), zone);
    else if (tier.kind === "days") marks = dayMarks(tier.days, range, zone);
    else if (tier.kind === "month") marks = monthMarks(range, zone);
    else marks = yearMarks(tier.years, range, zone);

    const row: { mark: Mark; x: number; label: string | null }[] = [];
    let last: Moment | undefined;
    for (const mark of marks) {
      if (compare(mark.at, range.from) < 0) continue;
      // A day the zone skipped starts at the same instant as the next one.
      if (last && compare(mark.at, last) === 0) continue;
      last = mark.at;
      row.push({
        mark,
        x: width / 2 + diffSeconds(mark.at, center) / secPerPx,
        label: tier === labelTier ? labelOf(tier, mark, toLocal(mark.at, zone), locale) : null,
      });
    }
    if (tier === labelTier && tier.kind === "years") {
      const stride = labelStride(row.map(({ label }) => label ?? ""), spacing);
      // Nothing stands before 10 billion years ago on its tier, and "now" beside it is short, so it
      // always has room. It is the one label that gives the widest view its scale.
      const oldest = (mark: Mark) => tier.years === 1e10 && mark.index === -1;
      for (const entry of row) if (entry.mark.index % stride !== 0 && !oldest(entry.mark)) entry.label = null;
    }

    const own: number[] = [];
    for (const { mark, x, label } of row) {
      const bucket = Math.round(x / BUCKET_PX);
      const drawn = !(occupied.has(bucket) || occupied.has(bucket - 1) || occupied.has(bucket + 1));
      if (drawn) own.push(bucket);
      if (drawn || label !== null) {
        out.push({ at: mark.at, x, rank, opacity, drawn, labelTier: tier === labelTier, label });
      }
    }
    // Only now, so ticks of one tier never hide each other.
    for (const bucket of own) occupied.add(bucket);
  }
  return { ticks: out, topRank: live.length > 1 ? 1 : 0 };
}
