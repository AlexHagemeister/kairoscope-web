// The ruler: which ticks show in a view, where, how strong, and what they say.
//
// Ported from draw() in the prototype (index.html), whose numbers Alex tuned by eye. What differs on
// purpose is listed in DESIGN.md, under "The tick system".

import { civilFromDays, daysFromCivil } from "./civil";
import { bySix, byTens, bySixty, inTurn, type LabelKind, type LabelMark } from "./label-kinds";
import { screenful } from "./label-size";
import { kindsAt, labelRow, LABELS_REACH_PX, type LabelText, type RulerLabel } from "./label-row";
import { clockTickLabel, monthTickLabel, yearLabel, yearTickLabel } from "./labels";
import { add, compare, DAY_SECONDS, diffSeconds, latest, moment, type Moment } from "./moment";
import { MILLION, YEAR_SECONDS } from "./numbers";
import { BIG_BANG, SINCE_KINDS, SINCE_LADDER, sinceLabel, sinceMarks, sinceWeight, type Spaced, type SinceMark, type SinceTier } from "./since";
import { toLocal, toMoment, type Zone } from "./zone";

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
  /** How many seconds apart its kind stand, about. */
  readonly interval: number;
  /** Px from the left edge of the screen. Ticks a little past either edge are included. */
  readonly x: number;
  /** 0 for the smallest live tier, 1 for the largest. Height and stroke follow it. */
  readonly rank: number;
  readonly opacity: number;
  /** In the one tier that sets the scale. These draw brighter. */
  readonly labelTier: boolean;
}

export interface Ruler {
  /** Largest tier first. */
  readonly ticks: readonly Tick[];
  /** From left to right. */
  readonly labels: readonly RulerLabel[];
  /** The highest rank among the live tiers. The label row stands above a tick this tall. */
  readonly topRank: number;
}

/** Half a tick's height in px: it reaches this far above and below the line. */
export function tickReach(rank: number, screenHeight: number): number {
  return 7 + rank * Math.min(65, screenHeight * 0.087);
}

/** From the tallest tick to the labels' baseline. Digits stand on it, so this much is clear. */
const LABEL_RISE_PX = 13;

/** The one baseline of every label, in px from the line and negative, since it is above: clear of the tallest tick, so no tick crosses a word. */
export function labelBaseline(topRank: number, screenHeight: number): number {
  return -(tickReach(topRank, screenHeight) + LABEL_RISE_PX);
}

/** A fainter tick is on its way in or out, and nobody sees it yet. */
const SEEN = 0.12;

/** The ticks that can be seen between two places, in the order they are passed on the way from one to the other. */
export function ticksPassed({ ticks }: Ruler, fromX: number, toX: number): Tick[] {
  const way = Math.sign(toX - fromX);
  return ticks.filter(({ x, opacity }) => opacity >= SEEN && (x - fromX) * way > 0 && (toX - x) * way >= 0)
    .sort((a, b) => (a.x - b.x) * way);
}

/** How fine a tick is: 0 for ten years and more, over a year, a month, a day, and an hour, to 5 for less. Those between count as the one before them: 6 hours as an hour. */
export const finenessOf = (interval: number) => 5 - [3600, DAY_SECONDS, 28 * DAY_SECONDS, 0.99 * YEAR_SECONDS, 9.9 * YEAR_SECONDS].filter((from) => interval >= from).length;

// --- the ladder ---

type Tier = Spaced & (
  | { readonly kind: "clock"; readonly ms: number }
  | { readonly kind: "days"; readonly days: number }
  | { readonly kind: "month" }
  | { readonly kind: "years"; readonly years: number }
);

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;

/** Smallest first. */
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
/** Ticks a little past the edge are there too. */
const EDGE_PX = 90;

// --- where each tier's ticks fall ---

interface Mark extends LabelMark {
  /** Steps from the tier's zero. */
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

const within = (segments: readonly Segment[], { from, to }: Range): Segment[] =>
  segments.filter((one) => compare(one.to, from) > 0 && compare(one.from, to) < 0)
    .map((one) => ({ ...one, from: latest(one.from, from), to: compare(one.to, to) < 0 ? one.to : to }));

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
    // Single years thin out by the number people read. Year 0 reads "1 BC", and the count starts there.
    yield { at, index: step === 1 && year < 0 ? 1 - year : index, year };
  }
}

// --- which of them are named ---

const interval = (seconds: number) => LADDER.find((tier) => tier.interval === seconds)!;
const clock = (ms: number) => interval(ms / 1000);
const MONTH = interval(2_629_800);
const WEEK = interval(7 * DAY_SECONDS);
const DAY = interval(DAY_SECONDS);
const YEARS = LADDER.filter((tier) => tier.kind === "years").toReversed();

const weekdayFromThursday = (day: number) => ((day % 7) + 7) % 7;

/** Each divides the one before it, and every label belongs to the first it is part of: midnight is a day and not an hour. */
const KINDS: readonly LabelKind<Tier, LabelMark>[] = [
  ...inTurn(YEARS.slice(0, 1)),
  ...YEARS.slice(1).flatMap(byTens),
  { tier: MONTH, apart: 6 * MONTH.interval, has: ({ index }) => index % 6 === 0 },
  ...bySix(MONTH),
  // Weeks turn on Thursday. First the one in the middle of each month. How far apart they stand is half of the longest two
  // steps in a row, since a Thursday right beside a first has no room, and the one after it is the next.
  { tier: WEEK, apart: 17.5 * DAY.interval, has: ({ index }) => Math.abs(civilFromDays(7 * index).day - 15) <= 3 },
  { tier: WEEK, apart: 7.5 * DAY.interval },
  // Seven does not divide. Monday is the nearest to the middle between two Thursdays, and Saturday of the longer half.
  { tier: DAY, apart: 4 * DAY.interval, has: ({ index }) => weekdayFromThursday(index) === 4 },
  { tier: DAY, apart: 2.5 * DAY.interval, has: ({ index }) => weekdayFromThursday(index) === 2 },
  ...inTurn([DAY]),
  ...inTurn([clock(12 * HOUR), clock(6 * HOUR)]),
  ...bySix(clock(HOUR)),
  ...bySixty([30, 15, 5, 1].map((minutes) => clock(minutes * MIN))),
  ...bySixty([30, 15, 5, 1].map((seconds) => clock(seconds * SEC))),
  ...[100, 10, 1].flatMap((ms) => byTens(clock(ms))),
];

function labelOf(tier: Tier, mark: Mark, zone: Zone, locale: string): string {
  if (tier.kind === "years") return yearTickLabel(mark.index, tier.years, mark.year ?? 0);
  const local = toLocal(mark.at, zone);
  return tier.kind === "month" ? monthTickLabel(local, locale) : clockTickLabel(local, tier.interval, locale);
}

/**
 * Further out than this the start of the count says "now", and closer in "1 BC": once a million years are this much of a
 * screen. Then the half millions are there on both sides, near enough that two can be read while neither shows. Each is
 * gone where the other begins, over this factor of zoom. They are less than a px apart.
 */
const NOW_FROM = 0.585;
const NOW_FADE = 1.2;
const startOfCount = ({ secPerPx, width }: View) => {
  const out = Math.log((secPerPx * screenful(width) * NOW_FROM) / (MILLION * YEAR_SECONDS));
  return { text: out < 0 ? yearLabel(0) : "now", share: Math.min(1, Math.abs(out) / Math.log(NOW_FADE)) };
};

// --- the ruler ---

interface Ladder<T extends Spaced, M extends LabelMark> {
  readonly tiers: readonly T[];
  readonly kinds: readonly LabelKind<T, LabelMark>[];
  marks(tier: T, range: Range): Iterable<M>;
  label(tier: T, mark: M): LabelText;
  /** The label tier is the densest whose ticks are at least this far apart, in px. */
  labelSpacing: number;
  /** How strong its ticks are at the least. */
  labelFloor: number;
  /** How strong a label of full size is. */
  labelStrength: number;
}

/**
 * Every tick in a view, ready to draw. Pure: the same view, zone, and locale always give the same
 * ruler. Near the Big Bang it counts forward from there (since.ts), and where the two ways of
 * counting meet, one ruler fades out and the other fades in.
 */
export function ticks(view: View, zone: Zone, locale: string): Ruler {
  const since = sinceWeight(view.center, view.secPerPx);
  if (since === 0) return ruler(view, calendar(zone, locale, view));
  if (since === 1) return ruler(view, SINCE);
  // They take turns, so two rulers never lie on each other.
  const shown = since < 0.5 ? ruler(view, calendar(zone, locale, view)) : ruler(view, SINCE);
  const strength = Math.abs(2 * since - 1);
  const faded = <T extends { readonly opacity: number }>(all: readonly T[]) => all.map((one) => ({ ...one, opacity: one.opacity * strength }));
  return { ...shown, ticks: faded(shown.ticks), labels: faded(shown.labels) };
}

const SINCE: Ladder<SinceTier, SinceMark> = {
  tiers: SINCE_LADDER,
  kinds: SINCE_KINDS,
  marks: sinceMarks,
  label: sinceLabel,
  // Half the usual room. Each tier here is as much as five times the last.
  labelSpacing: LABEL_SPACING_PX / 2,
  // In the long dark the ruler is all there is to read.
  labelFloor: 0.8,
  labelStrength: 0.85,
};

function calendar(zone: Zone, locale: string, view: View): Ladder<Tier, Mark> {
  // The widest range a tier is asked for. The narrower ones are cut out of it, since finding where the clock changes is slow.
  let segments: Segment[] | undefined;
  return {
    tiers: LADDER,
    kinds: KINDS,
    marks(tier, range) {
      if (tier.kind === "clock") {
        segments ??= offsetSegments(rangeOf(view, LABELS_REACH_PX), zone);
        return clockMarks(tier.ms, within(segments, range), zone);
      }
      if (tier.kind === "days") return dayMarks(tier.days, range, zone);
      if (tier.kind === "month") return monthMarks(range, zone);
      return yearMarks(tier.years, range, zone);
    },
    label(tier, mark) {
      if (tier.kind !== "years" || mark.index !== 0) return { text: labelOf(tier, mark, zone, locale) };
      return startOfCount(view);
    },
    labelSpacing: LABEL_SPACING_PX,
    labelFloor: 0,
    labelStrength: 0.72,
  };
}

/** What is on the screen, and this far past its edges. */
function rangeOf({ center, secPerPx, width }: View, reachPx: number): Range {
  const half = (width / 2 + reachPx) * secPerPx;
  return { from: latest(add(center, -half), BIG_BANG), to: add(center, half) };
}

function ruler<T extends Spaced, M extends LabelMark>(view: View, ladder: Ladder<T, M>): Ruler {
  const { center, secPerPx, width } = view;
  const present = kindsAt(ladder.kinds, secPerPx, width);
  const named = new Set(present.map(({ kind }) => kind.tier));
  const [far, near] = [LABELS_REACH_PX, EDGE_PX].map((reach) => rangeOf(view, reach));
  const known = new Map<T, { mark: M; x: number }[]>();
  /** A tier's ticks, from left to right. Those with labels go as far out as the labels need. */
  const placed = (tier: T) => {
    const found = known.get(tier);
    if (found) return found;
    const row: { mark: M; x: number }[] = [];
    let last: Moment | undefined;
    const range = named.has(tier) ? far : near;
    for (const mark of ladder.marks(tier, range)) {
      if (compare(mark.at, range.from) < 0) continue;
      // A day the zone skipped starts at the same instant as the next one.
      if (last && compare(mark.at, last) === 0) continue;
      last = mark.at;
      row.push({ mark, x: width / 2 + diffSeconds(mark.at, center) / secPerPx });
    }
    known.set(tier, row);
    return row;
  };
  const live = ladder.tiers.filter(({ interval }) => {
    const spacing = interval / secPerPx;
    return spacing > CULL_PX && spacing < MAX_SPACING_PX;
  });
  const labelTier = live.findIndex(({ interval }) => interval / secPerPx >= ladder.labelSpacing);
  const steps = Math.max(1, live.length - 1);

  const opacityOf = (i: number) => {
    const faded = Math.min(1, (live[i].interval / secPerPx - CULL_PX) / (FULL_PX - CULL_PX)) * (0.35 + 0.65 * (i / steps));
    return i === labelTier ? Math.max(faded, ladder.labelFloor) : faded;
  };

  const out: Tick[] = [];
  const occupied = new Set<number>();
  for (let i = live.length - 1; i >= 0; i--) {
    const rank = i / steps;
    const opacity = opacityOf(i);
    const own: number[] = [];
    for (const { mark, x } of placed(live[i])) {
      if (x < -EDGE_PX || x > width + EDGE_PX) continue;
      const bucket = Math.round(x / BUCKET_PX);
      if (occupied.has(bucket) || occupied.has(bucket - 1) || occupied.has(bucket + 1)) continue;
      own.push(bucket);
      out.push({ at: mark.at, interval: live[i].interval, x, rank, opacity, labelTier: i === labelTier });
    }
    // Only now, so ticks of one tier never hide each other.
    for (const bucket of own) occupied.add(bucket);
  }
  const labels = labelRow({
    present,
    marks: placed,
    label: ladder.label,
    strength: ladder.labelStrength,
  }, secPerPx, width);
  return { ticks: out, labels, topRank: live.length > 1 ? 1 : 0 };
}
