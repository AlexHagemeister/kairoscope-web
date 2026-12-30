// The ruler: which ticks show in a view, where, how strong, and what they say.
//
// Ported from draw() in the prototype (index.html), whose numbers Alex tuned by eye. What differs on
// purpose is listed in DESIGN.md, under "The tick system".

import { civilFromDays, daysFromCivil, type LocalTime } from "./civil";
import { clockTickLabel, labelWidth, monthTickLabel, yearTickLabel } from "./labels";
import { add, compare, DAY_SECONDS, diffSeconds, latest, moment, type Moment } from "./moment";
import { FORMS, YEAR_SECONDS, type Form } from "./numbers";
import { BIG_BANG, clockSteps, SINCE_LADDER, sinceLabel, sinceMarks, sinceWeight, type Labeled, type SinceMark, type SinceTier } from "./since";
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
  /** False when a larger tick already stands here. Its label still shows: it names the same moment. */
  readonly drawn: boolean;
  /** In the one tier that sets the scale. These draw brighter, and the labels are theirs if they fit. */
  readonly labelTier: boolean;
  readonly label: string | null;
  /** How strongly the row of labels shows: as strongly as the label tier's ticks. */
  readonly rowOpacity: number;
  /** How much of that this label has. Below 1 on its way off the screen. */
  readonly labelOpacity: number;
}

export interface Ruler {
  /** Largest tier first. */
  readonly ticks: readonly Tick[];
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
  return ticks.filter(({ x, drawn, opacity }) => drawn && opacity >= SEEN && (x - fromX) * way > 0 && (toX - x) * way >= 0)
    .sort((a, b) => (a.x - b.x) * way);
}

/** How fine a tick is: 0 for ten years and more, over a year, a month, a day, and an hour, to 5 for less. Those between count as the one before them: 6 hours as an hour. */
export const finenessOf = (interval: number) => 5 - [3600, DAY_SECONDS, 28 * DAY_SECONDS, 0.99 * YEAR_SECONDS, 9.9 * YEAR_SECONDS].filter((from) => interval >= from).length;

// --- the ladder ---

type Tier = Labeled & (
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
  ].map((ms) => ({ kind: "clock", ms, interval: ms / 1000, steps: clockSteps(ms) }) as const),
  { kind: "days", days: 1, interval: DAY_SECONDS, steps: [1, 2, 4] },
  { kind: "days", days: 7, interval: 7 * DAY_SECONDS, steps: [1, 2] },
  { kind: "month", interval: 2_629_800, steps: [1, 2, 3, 6] },
  ...[1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10].map(
    (years) => ({ kind: "years", years, interval: years * YEAR_SECONDS, steps: [1, 2, 4, 5] }) as const,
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
    // Single years thin out by the number people read. Year 0 reads "1 BC", and the count starts there.
    yield { at, index: step === 1 && year < 0 ? 1 - year : index, year };
  }
}

function labelOf(tier: Tier, mark: Mark, local: LocalTime, locale: string, form: Form, every: number): string {
  switch (tier.kind) {
    case "clock":
    case "days":
      return clockTickLabel(local, tier.interval, locale);
    case "month":
      return monthTickLabel(local, locale);
    case "years":
      return yearTickLabel(mark.index, tier.years, mark.year ?? 0, form, every);
  }
}

// --- the ruler ---

interface Ladder<T extends Labeled, M extends { at: Moment; index: number }> {
  readonly tiers: readonly T[];
  marks(tier: T, range: Range): Iterable<M>;
  /**
   * `spacing` is the px between this tier's ticks, and `every` how many of them there are to a label.
   * `form` is given where the tuned labels leave too few.
   */
  label(tier: T, mark: M, spacing: number, form: Form | undefined, every: number): string;
  /** The label tier is the densest whose ticks are at least this far apart, in px. */
  labelSpacing: number;
  /** The least strength of the label tier. */
  labelFloor: number;
  /** Long labels keep only every second, fifth, or tenth. */
  thins(tier: T): boolean;
  /** A label that stays when its neighbors thin out. */
  keeps(tier: T, mark: M): boolean;
}

/**
 * Every tick in a view, ready to draw. Pure: the same view, zone, and locale always give the same
 * ruler. Near the Big Bang it counts forward from there (since.ts), and where the two ways of
 * counting meet, one ruler fades out and the other fades in.
 */
export function ticks(view: View, zone: Zone, locale: string): Ruler {
  const since = sinceWeight(view.center, view.secPerPx);
  if (since === 0) return ruler(view, calendar(zone, locale));
  if (since === 1) return ruler(view, SINCE);
  // They take turns, so two rulers never lie on each other.
  const shown = since < 0.5 ? ruler(view, calendar(zone, locale)) : ruler(view, SINCE);
  const strength = Math.abs(2 * since - 1);
  const faded = shown.ticks.map((tick) => ({ ...tick, opacity: tick.opacity * strength, rowOpacity: tick.rowOpacity * strength }));
  return { ...shown, ticks: faded };
}

const SINCE: Ladder<SinceTier, SinceMark> = {
  tiers: SINCE_LADDER,
  marks: sinceMarks,
  label: sinceLabel,
  // Half the usual room, and thinned out to fit. Each tier here is as much as five times the last,
  // and at the usual spacing some views would have no label at all.
  labelSpacing: LABEL_SPACING_PX / 2,
  // In the long dark the ruler is all there is to read.
  labelFloor: 0.8,
  thins: () => true,
  keeps: () => false,
};

function calendar(zone: Zone, locale: string): Ladder<Tier, Mark> {
  let segments: Segment[] | undefined;
  return {
    tiers: LADDER,
    marks(tier, range) {
      if (tier.kind === "clock") return clockMarks(tier.ms, (segments ??= offsetSegments(range, zone)), zone);
      if (tier.kind === "days") return dayMarks(tier.days, range, zone);
      if (tier.kind === "month") return monthMarks(range, zone);
      return yearMarks(tier.years, range, zone);
    },
    label(tier, mark, _, form, every) {
      const local = toLocal(mark.at, zone);
      // Months standing in for years still say which year begins.
      if (form && tier.kind === "month" && mark.index % 12 === 0) return yearTickLabel(0, 1, mark.index / 12, form, 1);
      return labelOf(tier, mark, local, locale, form ?? "full", every);
    },
    labelSpacing: LABEL_SPACING_PX,
    labelFloor: 0,
    thins: (tier) => tier.kind === "years",
    // Nothing stands before 10 billion years ago on its tier, and "now" beside it is short, so it
    // always has room. It is the one label that gives the widest view its scale.
    keeps: (tier, mark) => tier.kind === "years" && tier.years === 1e10 && mark.index === -1,
  };
}

/** A label whose tick has left the screen fades as it slides off, so no stray piece of a word is left. */
function onScreen(x: number, width: number, label: string): number {
  const past = Math.max(-x, x - width, 0);
  return Math.max(0, 1 - past / (labelWidth(label) / 2) / GONE_BY);
}
/** The share of half a label that has slid off when the last of it fades out. */
const GONE_BY = 0.45;

/** The least air between two labels. */
const LABEL_GAP_PX = 14;
/** Where otherwise only one would fit, and as the very last resort. */
const CLOSE_GAP_PX = 10;
const TIGHT_GAP_PX = 6;

interface Placed<M> {
  mark: M;
  x: number;
}
type LabelRow<M> = (Placed<M> & { label: string })[];

const isStart = ({ mark }: Placed<{ index: number }>) => mark.index === 0;
/** Years, months, and a new count can stand closer than a tier's ticks do on average. */
const touches = (row: LabelRow<unknown>) =>
  row.some(({ x, label }, i) => i > 0 && x - row[i - 1].x < (labelWidth(label) + labelWidth(row[i - 1].label)) / 2 + TIGHT_GAP_PX);

/** Where a count starts, its longer label counts for nothing here, since its neighbors make room. Two starts can't. */
function widestOf(row: LabelRow<{ index: number }>): number {
  const spared = row.filter(isStart).length < 2;
  return Math.max(0, ...row.map((entry) => (spared && isStart(entry) ? 0 : labelWidth(entry.label))));
}

/**
 * Whether labels this far apart always leave two on the screen, each at least three fifths whole,
 * wherever the row stands. Not whether they do right now: then they would come and go under a drag.
 */
const alwaysTwo = (apart: number, widest: number, width: number) => 2 * apart + widest / 5 <= width;

/**
 * The row of labels. The label tier has it, thinned out where its labels would touch. Its ticks can
 * be most of a screen apart, though, and then a smaller tier labels its rounder ticks instead: the
 * even years, or every fifth. That depends on the zoom, and on the place only as far as the words there
 * are longer. It moves no tick.
 */
function labelRow<T extends Labeled, M extends { at: Moment; index: number }>(
  live: readonly T[],
  labelTier: number,
  ladder: Ladder<T, M>,
  placed: readonly Placed<M>[][],
  { secPerPx, width }: View,
): LabelRow<M> {
  const spacingOf = (tier: number) => live[tier].interval / secPerPx;
  const every = (tier: number, step: number, form?: Form): LabelRow<M> => {
    const row = placed[tier].flatMap((entry) => {
      if (entry.mark.index % step !== 0 && !ladder.keeps(live[tier], entry.mark)) return [];
      return [{ ...entry, label: ladder.label(live[tier], entry.mark, spacingOf(tier), form, step) }];
    });
    // Where the count starts again, at a new year, the label is longer, and none may touch it.
    const starts = row.filter(isStart);
    return row.filter((entry) => isStart(entry) || ladder.keeps(live[tier], entry.mark) || starts.every((start) =>
      Math.abs(start.x - entry.x) >= (labelWidth(entry.label) + labelWidth(start.label)) / 2 + TIGHT_GAP_PX));
  };

  const spacing = spacingOf(labelTier);
  let tuned = { apart: spacing, row: every(labelTier, 1) };
  if (ladder.thins(live[labelTier])) {
    const thinned = [1, 2, 5, 10].map((step) => ({ apart: step * spacing, row: step === 1 ? tuned.row : every(labelTier, step) }));
    tuned = thinned.find(({ apart, row }) => apart >= widestOf(row) + LABEL_GAP_PX) ?? thinned[3];
  }
  if (alwaysTwo(tuned.apart, widestOf(tuned.row), width)) return tuned.row;

  // Words are left out only where no row of whole ones does.
  for (const form of FORMS) {
    let best: { row: LabelRow<M>; score: number } | null = null;
    for (let tier = 0; tier <= labelTier; tier++) {
      for (const step of live[tier].steps) {
        const apart = step * spacingOf(tier);
        // Too close for any label, or too far for all of them.
        if (apart < 30 || 2 * apart > width) continue;
        const row = every(tier, step, form);
        const widest = widestOf(row);
        if (apart < widest + (form === "full" || form === "plain" ? CLOSE_GAP_PX : TIGHT_GAP_PX) || !alwaysTwo(apart, widest, width) || touches(row)) continue;
        // The fewest that do. Every fourth is less round, and labels close together are less calm.
        const lacks = (step === 4 ? 1 : 0) + (apart < LABEL_SPACING_PX ? 2 : 0) + (apart < widest + LABEL_GAP_PX ? 4 : 0);
        const score = apart - lacks * width;
        if (!best || score > best.score) best = { row, score };
      }
    }
    if (best) return best.row;
  }
  return tuned.row;
}

function ruler<T extends Labeled, M extends { at: Moment; index: number }>(
  view: View,
  ladder: Ladder<T, M>,
): Ruler {
  const { center, secPerPx, width } = view;
  const half = (width / 2 + EDGE_PX) * secPerPx;
  const range: Range = { from: latest(add(center, -half), BIG_BANG), to: add(center, half) };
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

  const placed = live.map((tier) => {
    const row: Placed<M>[] = [];
    let last: Moment | undefined;
    for (const mark of ladder.marks(tier, range)) {
      if (compare(mark.at, range.from) < 0) continue;
      // A day the zone skipped starts at the same instant as the next one.
      if (last && compare(mark.at, last) === 0) continue;
      last = mark.at;
      row.push({ mark, x: width / 2 + diffSeconds(mark.at, center) / secPerPx });
    }
    return row;
  });
  const labels = labelTier < 0 ? [] : labelRow(live, labelTier, ladder, placed, view);
  const said = new Map(labels.map(({ mark, label }) => [mark, label]));
  const rowOpacity = labelTier < 0 ? 0 : opacityOf(labelTier);

  const out: Tick[] = [];
  const occupied = new Set<number>();
  for (let i = live.length - 1; i >= 0; i--) {
    const rank = i / steps;
    const opacity = opacityOf(i);
    const own: number[] = [];
    for (const { mark, x } of placed[i]) {
      const label = said.get(mark) ?? null;
      const bucket = Math.round(x / BUCKET_PX);
      const drawn = !(occupied.has(bucket) || occupied.has(bucket - 1) || occupied.has(bucket + 1));
      if (drawn) own.push(bucket);
      if (drawn || label !== null) {
        const labelOpacity = label === null ? 0 : onScreen(x, width, label);
        out.push({ at: mark.at, interval: live[i].interval, x, rank, opacity, drawn, labelTier: i === labelTier, label, rowOpacity, labelOpacity });
      }
    }
    // Only now, so ticks of one tier never hide each other.
    for (const bucket of own) occupied.add(bucket);
  }
  return { ticks: out, topRank: live.length > 1 ? 1 : 0 };
}
