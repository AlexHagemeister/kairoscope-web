// The fast half: run it every frame. It only moves, fades, and cuts to the screen what prepare()
// decided. Every coordinate it gives is on the screen or a little past its edge.

import { compare, diffSeconds, earliest, type Moment, type View } from "../time";
import { gather, type Range } from "./groups";
import type { Window } from "./lanes";
import { stacksAt, strengthAt, type Stack, type TakenByNumber } from "./pictures";
import { shareInside } from "./inside";
import { canBeCounted, isOnlyNow, lasting, MORE_DIGITS, type Entry, type Inset, type Item, type Prepared } from "./prepare";
import { SEEN, type Profile } from "./profile";
import { specksAt, type Speck } from "./specks";
import { mostOf, passesFrom, sizeAt } from "./size";
import { ARRIVES_EARLY, CORNER_FADE_PX, EVENT_LEAVES_SCREENS, FADE_ZOOM, GAP_PX, GROUP_SPACING_PX, LOOSE_SECONDS, MIN_SHAPE_PX, MORE_GAP_PX, NAME_INSET_PX, OPEN_PX, OVER_YIELDS_SCREENS, PHONE_PX, RING_PAD_PX, RING_PX, SPAN_YIELDS_SCREENS, THINS_LATE, TOUCHABLE, UNKNOWN_FADE_PX } from "./tuning";

export interface ShapeStop {
  readonly x: number;
  /** 0 to 1, before the mark's opacity. */
  readonly alpha: number;
}

export interface Mark {
  readonly item: Item;
  readonly span: boolean;
  readonly lane: number;
  /** Px from the line: below it for a person's own, and negative, above it, for history. The name's baseline is `nameRise` of its size above it on either side. */
  readonly y: number;
  /** The shape's ends. */
  readonly left: number;
  readonly right: number;
  /** The part of the shape that a finger finds, where that is not all of it: a button lies over the rest. */
  readonly touch?: readonly [left: number, right: number];
  /** How strong it is along its length, left to right. Never empty. */
  readonly stops: readonly ShapeStop[];
  /**
   * 1 when an event is too small on the screen to have a length and is drawn as a dot at `center`, 0
   * when it is drawn as its stops, and in between while it opens up. Always 0 for a span.
   */
  readonly dot: number;
  readonly center: number;
  /** How thick to draw it, as a share of what it is elsewhere. Its place and length are what they are. */
  readonly size: number;
  /** For all of it, name included. */
  readonly opacity: number;
  readonly name: {
    readonly text: string;
    readonly left: number;
    /** At its size. */
    readonly width: number;
    readonly opacity: number;
    /** Of its letters, as a share of what they are elsewhere. */
    readonly size: number;
    /** Px it may reach past the dot, for one that swells as one goes through it. Left out for all others. */
    readonly pastDot?: number;
  } | null;
}

export interface Group {
  /** The number to show. */
  readonly count: number;
  /** A faint number on its way out or in, for entries that a neighbor counts. It holds nothing itself. */
  readonly passing: boolean;
  /** The middle of the number, or of a plain dot when it holds one. */
  readonly x: number;
  readonly y: number;
  /** Of the ring around the number, or of the dot. */
  readonly width: number;
  readonly height: number;
  /** Of the digits, the ring, and the dot, as a share of what they are elsewhere. */
  readonly size: number;
  /** From the first to the last of what it holds. */
  readonly left: number;
  readonly right: number;
  readonly opacity: number;
  /** Its members, for `membersOf`: ranges of `Prepared.counted`. Empty when passing. */
  readonly ranges: readonly Range[];
}

export interface Layout {
  readonly marks: readonly Mark[];
  readonly groups: readonly Group[];
  /** The person's photos, those that lie under others first. */
  readonly stacks: readonly Stack[];
  /** On the line itself, where each of those photos is. */
  readonly specks: readonly Speck[];
  /** How many of the person's own reach across this view with no lane left for them. */
  readonly more: {
    readonly count: number;
    /** When it is only one. */
    readonly name: string | null;
    readonly left: number;
    /** About how wide the words for it are. */
    readonly width: number;
    readonly y: number;
    readonly opacity: number;
  } | null;
}

/** Shapes are cut here, past the screen's edge. A canvas gradient fails on very large numbers. */
const EDGE_PX = 40;
/** Weaker than this cannot be seen. */
const FAINT = 0.004;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** Runs for every entry in every frame, and nearly all are past one end of the fade or the other. */
const ramp = (ratio: number) => (ratio <= 1 ? 0 : ratio >= FADE_ZOOM ? 1 : Math.log(ratio) / Math.log(FADE_ZOOM));

/** Most of its strength comes early, while it is small, so that one sees it swell and not fade in. */
const arriving = (share: number) => (share === 0 || share === 1 ? share : 1 - (1 - share) ** ARRIVES_EARLY);

/** How it goes while one goes through it: late, so that one sees it swell and not fade out. */
const leaving = (zoom: number, { closest }: Window, passes: number) =>
  zoom >= passes ? 1 : zoom <= closest ? 0 : 1 - (Math.log(passes / zoom) / Math.log(passes / closest)) ** THINS_LATE;

/** Fades in and out inside the window, so nothing is ever drawn where it would not fit. What comes `evenly` does so as something else goes, and `passes` is where one begins to go through it. */
const strength = (window: Window | null, zoom: number, evenly = false, passes = 0) => {
  if (!window) return 0;
  const come = ramp(window.widest / zoom);
  return Math.min(passes > 0 ? leaving(zoom, window, passes) : ramp(zoom / window.closest), evenly ? come : arriving(come));
};
/** Where one begins to go through an entry. A moment is no stretch, unless it is only known to a day or so. */
const passesAt = (entry: Entry) => {
  const { place } = entry;
  return place ? passesFrom({ closest: place.shape.closest, widest: (place.name ?? place.shape).widest }, lasting(entry)) : 0;
};

/** Where each own item is at a zoom. 0 when it shows, and otherwise one of these. */
const IN_GROUP = 1;
/** Hidden, and too long on the screen to stand at one place. */
const ACROSS = 2;

/**
 * How much an entry that is ACROSS has to be counted, 0 to 1: a person looking at its time would expect
 * it here. What is wide for that is hidden only while you are far inside it, and shows from further out.
 * An event that no lane has room for is counted in a group there.
 */
function missed(entry: Entry, zoom: number): number {
  const { item, place, profile, length, pictured } = entry;
  const screens = lasting(entry) / (PHONE_PX * zoom);
  // One dated to the day never leaves by itself, so where its picture has gone it is in its lane or counted, until one is far inside that day.
  const isDay = pictured !== null && length <= LOOSE_SECONDS;
  const most = !profile.span && !isDay ? (place || pictured !== null ? 1 : EVENT_LEAVES_SCREENS) : item.timing.end === "ongoing" ? SPAN_YIELDS_SCREENS : OVER_YIELDS_SCREENS;
  // Some find a lane only when one is inside them already (`nameWhilePassing`). Until then they are as far out of scale as the rest.
  const comesLate = place !== null && profile.span && lasting(entry) > most * PHONE_PX * place.shape.widest;
  if (place && !comesLate && zoom > place.shape.closest * FADE_ZOOM) return 1;
  return ramp((most * FADE_ZOOM) / screens);
}

interface Whereabouts {
  /** 0 to 1: how strongly it shows in its lane. */
  readonly shown: Float64Array;
  readonly state: Uint8Array;
  /** 0 to 1: how fully it has arrived in its group or in `more`. It starts to be counted once it is half gone from its lane. */
  readonly weight: Float64Array;
}

function whereabouts(own: readonly Entry[], zoom: number, now: Moment): Whereabouts {
  const shown = new Float64Array(own.length);
  const state = new Uint8Array(own.length);
  const weight = new Float64Array(own.length);
  // A plain loop, here and in `layout`: with thousands of entries in every frame it is worth it.
  for (let i = 0; i < own.length; i++) {
    const { item, place, from, to, anchor, pictured } = own[i];
    const passes = passesAt(own[i]);
    shown[i] = strength(place && place.shape, zoom, pictured !== null, passes);
    // What one goes through is around one, and not missing.
    if (zoom < passes) continue;
    const hidden = 2 * (1 - shown[i] - (pictured === null ? 0 : strengthAt(zoom, { closest: pictured }))) - 1;
    if (hidden <= 0) continue;
    // What stands at the dot leaves its group behind as now moves on.
    const seconds = isOnlyNow(item) ? lasting(own[i]) : compare(from, now) < 0 ? diffSeconds(earliest(to, now), from) : diffSeconds(now, anchor);
    const long = 2 * ramp(seconds / zoom / GROUP_SPACING_PX) - 1;
    state[i] = long <= 0 ? IN_GROUP : ACROSS;
    weight[i] = hidden * Math.min(1, 2 * Math.abs(long));
  }
  return { shown, state, weight };
}

/** How much of the screen an own item covers. What stands at the dot counts as a little stretch before it. */
function pxOnScreen({ from, to }: Entry, { center, secPerPx, width }: View, now: Moment): number {
  const x = (at: Moment) => width / 2 + diffSeconds(earliest(at, now), center) / secPerPx;
  const right = x(to);
  const left = Math.min(x(from), right - EDGE_PX);
  return Math.min(right, width) - Math.max(left, 0);
}

export function layout(prepared: Prepared, view: View, now: Moment): Layout {
  const { own, counted, history, rows } = prepared;
  const { center, secPerPx: zoom, width } = view;
  const xOf = (at: Moment) => width / 2 + diffSeconds(at, center) / zoom;
  const dotX = xOf(now);
  const reach = (width / 2 + UNKNOWN_FADE_PX + EDGE_PX) * zoom;

  const marks: Mark[] = [];
  const show = (entry: Entry, laneRows: readonly number[], opacity: number, nameInset = NAME_INSET_PX) => {
    const { place } = entry;
    if (!place || opacity < FAINT) return;
    const most = mostOf(entry.item);
    const passes = passesAt(entry);
    // What is only at the dot has no line for its name to lie in, so it gets no larger than there is room for.
    const growth = isOnlyNow(entry.item) ? { passes: 0, until: place.shape.closest } : { passes, until: entry.profile.span ? passes : 0 };
    const sizeIn = ({ widest }: Window) => sizeAt(zoom, widest, most, growth);
    const nameSize = place.name ? sizeIn(place.name) : 1;
    // What it swells by hangs over the dot, where nothing else is, so that it does not lose its first letters at the edge.
    const swells = place.name && growth.passes > zoom && entry.item.timing.end === "ongoing" ? nameSize - sizeAt(growth.passes, place.name.widest, most, growth) : 0;
    // `markOf` drops what is off the screen, by its exact place. Thousands are worth a quick look first.
    const past = reach + entry.nameWidth * nameSize * zoom;
    if (diffSeconds(center, entry.to) > past || diffSeconds(earliest(entry.from, now), center) > past) return;
    // The mark's own strength is on it too. Both at once, and it would come in twice as fast.
    const nameOpacity = Math.min(1, strength(place.name, zoom, entry.pictured !== null, place.name?.closest === place.shape.closest ? passes : 0) / opacity);
    const mark = markOf(entry, xOf, dotX, width, opacity, place.lane, laneRows[place.lane], nameOpacity, nameInset, sizeIn(place.shape), nameSize, swells * entry.nameWidth);
    if (mark) marks.push(mark);
  };
  for (const entry of history) show(entry, rows.history, strength(entry.place && entry.place.shape, zoom, false, passesAt(entry)));
  const { shown, state, weight: hidden } = whereabouts(own, zoom, now);
  const ownFrom = marks.length;
  for (let i = 0; i < own.length; i++) if (shown[i] >= FAINT) show(own[i], rows.own, shown[i], Math.max(NAME_INSET_PX, rows.insets.own[own[i].place!.lane].left));

  // Sums up to each of those a number can count, so that any run of them can be weighed at once.
  const weights = new Float64Array(counted.length + 1);
  const counts = new Uint32Array(counted.length + 1);
  let k = 0;
  let acrossCount = 0;
  let acrossWeight = 0;
  let across: Entry | null = null;
  for (let i = 0; i < own.length; i++) {
    const entry = own[i];
    if (canBeCounted(entry)) {
      weights[k + 1] = weights[k] + (state[i] === IN_GROUP ? hidden[i] : 0);
      counts[k + 1] = counts[k] + Number(state[i] === IN_GROUP);
      k++;
    }
    if (state[i] !== ACROSS) continue;
    const px = pxOnScreen(entry, view, now);
    const counted = missed(entry, zoom);
    if (counted === 0 || px <= 0) continue;
    // As strong as the one that shows most, since two that come at once are no reason to hurry.
    acrossWeight = Math.max(acrossWeight, hidden[i] * counted * Math.min(1, px / EDGE_PX));
    acrossCount += 1;
    across = entry;
  }

  const countIn = (ranges: readonly Range[]) =>
    ranges.reduce((sum, [first, end]) => sum + counts[end] - counts[first], 0);
  const groups: Group[] = [];
  const numbers: TakenByNumber[] = [];
  const half = (width / 2 + EDGE_PX) * zoom;
  const weight = (first: number, end: number) => weights[end] - weights[first];
  for (const g of gather(prepared.tree, zoom, center, half, counted, weight)) {
    const holds = countIn(g.ranges);
    const count = holds || countIn(g.passing);
    if (count === 0 || (holds === 0 && g.opacity < FAINT)) continue;
    const groupWidth = count === 1 ? MIN_SHAPE_PX : g.size * Math.max(RING_PX, String(count).length * prepared.digitWidth + RING_PAD_PX);
    const x = xOf(g.center);
    const opacity = g.opacity * shareInside(rows.insets.groups, width, x - groupWidth / 2, x + groupWidth / 2);
    numbers.push({ left: x - groupWidth / 2, right: x + groupWidth / 2, opacity, anywhere: g.opacity });
    if (x < -EDGE_PX || x > width + EDGE_PX || opacity < Math.min(FAINT, g.opacity)) continue;
    const [left, right] = reachOf(holds === 0 ? g.passing : g.ranges, counts).map((i) => xOf(counted[i].anchor));
    groups.push({
      left: Math.min(left, dotX), right: Math.min(right, dotX),
      count, passing: holds === 0, x, y: rows.groups, width: groupWidth, height: count === 1 ? MIN_SHAPE_PX : g.size * RING_PX, size: g.size, opacity,
      ranges: holds === 0 ? [] : g.ranges,
    });
  }

  const more = across && moreAt(prepared, across, acrossCount, acrossWeight, width);
  rows.insets.own.forEach((inset, lane) => {
    const words = more && rows.moreFromRight !== null && lane === rows.own.length - 1 ? { px: more.width + MORE_GAP_PX + (inset.right === 0 ? rows.moreFromRight : 0), opacity: more.opacity } : NO_WORDS;
    if (inset.left === 0 && inset.right === 0 && words.opacity === 0) return;
    besideButtons(marks, ownFrom, lane, inset, words, width, dotX);
  });

  return {
    marks: marks.filter(({ opacity }) => opacity >= FAINT),
    groups,
    stacks: rows.pictures && prepared.pictures ? stacksAt(prepared.pictures, view, rows.pictures, rows.pictures.name < rows.pictures.y ? numbers : [], rows.insets.groups) : [],
    specks: prepared.pictures ? specksAt(prepared.pictures, view) : [],
    more,
  };
}

const NO_WORDS = { px: 0, opacity: 0 };

/** Where the words for how many more there are stand. */
function moreAt({ rows, digitWidth }: Prepared, { text, nameWidth }: Entry, count: number, opacity: number, screen: number): NonNullable<Layout["more"]> {
  const name = count === 1 && rows.moreFromRight === null ? text : null;
  const width = name === null ? MORE_DIGITS * digitWidth : 4 * digitWidth + nameWidth;
  return { count, name, width, left: rows.moreFromRight === null ? rows.moreLeft : screen - rows.moreFromRight - width, y: rows.more, opacity };
}

/**
 * The marks of a lane that is as low as the buttons in the corners, or has the words for how many more there are at its right
 * end, which take so many px there, as far as they show. A line runs on to the edge of the screen, since an end there would say when. Its name moves in, clear of the
 * buttons, those words, and its neighbors, and where it has no room it fades and the line stays. A dot fades before it is
 * under a button, as it would at the edge.
 */
function besideButtons(marks: Mark[], first: number, lane: number, button: Inset, words: typeof NO_WORDS, width: number, dotX: number) {
  const row = marks.map((mark, i) => ({ mark, i })).filter(({ mark, i }) => i >= first && mark.lane === lane).sort((a, b) => a.mark.center - b.mark.center);
  const withWords = { left: button.left, right: button.right + words.px };
  /** From how it is without the words to how it is beside them, as they come. */
  const asTheyCome = (without: number, beside: number) => without + words.opacity * (beside - without);
  // A finger finds the words where they can be read, and not the line under them.
  const touchEnd = width - button.right - (words.opacity >= TOUCHABLE ? words.px : 0);
  const near = (gap: number, opacity: number) => 1 - opacity * clamp(1 - gap / GAP_PX, 0, 1);
  row.forEach(({ mark, i }, k) => {
    const { left, right, dot, center, name } = mark;
    const dotIn = (inset: Inset) => shareInside(inset, width, center - MIN_SHAPE_PX / 2, center + MIN_SHAPE_PX / 2);
    const opacity = mark.opacity * (1 - dot * (1 - asTheyCome(dotIn(button), dotIn(withWords))));
    marks[i] = { ...mark, opacity, touch: [Math.max(left, button.left), Math.min(right, touchEnd)] };
    if (!name) return;
    // A name passes the dot by no more than it swells, and goes as its line leaves the part of the lane that names have.
    const placeIn = (inset: Inset) => {
      if (inset.left === 0 && inset.right === 0) return { at: name.left, free: 1 };
      const [low, high] = [inset.left > 0 ? inset.left : -Infinity, width - inset.right];
      const at = Math.min(clamp(name.left, low, Math.max(low, high - name.width)), dotX + (name.pastDot ?? 0) - name.width);
      return { at, free: Math.min(shareInside(inset, width, at, at + name.width), clamp(Math.min(right - low, high - left) / CORNER_FADE_PX + 1, 0, 1)) };
    };
    const [without, beside] = [placeIn(button), placeIn(withWords)];
    // One that would go further than that is gone there, and so need not hurry.
    const at = asTheyCome(without.at, Math.max(beside.at, without.at - name.width - CORNER_FADE_PX));
    // On its way it can still reach under the words.
    let free = asTheyCome(without.free, Math.min(beside.free, shareInside(withWords, width, at, at + name.width)));
    row.forEach((other, n) => {
      if (n === k || (n > k && at <= name.left)) return;
      // Those before it have moved already.
      const it = marks[other.i];
      const gapTo = (from: number, to: number) => (n < k ? at - to : from - at - name.width);
      free = Math.min(free, near(gapTo(it.left, it.right), it.opacity));
      if (it.name) free = Math.min(free, near(gapTo(it.name.left, it.name.left + it.name.width), it.opacity * it.name.opacity));
    });
    marks[i] = { ...marks[i], name: { ...name, left: at, opacity: name.opacity * free } };
  });
}

/** The first and last member that is really in the group: others in its ranges may show by themselves. */
function reachOf(ranges: readonly Range[], counts: Uint32Array): [number, number] {
  const isIn = (i: number) => counts[i + 1] > counts[i];
  let first = ranges.reduce((least, range) => Math.min(least, range[0]), Infinity);
  let last = ranges.reduce((most, range) => Math.max(most, range[1]), 0) - 1;
  while (first < last && !isIn(first)) first++;
  while (last > first && !isIn(last)) last--;
  return [first, last];
}

/** Where an entry falls on the line itself, whether or not it shows in a lane. Null when it is off the screen. */
export function trace(entry: Entry, view: View, now: Moment): Mark | null {
  const xOf = (at: Moment) => view.width / 2 + diffSeconds(at, view.center) / view.secPerPx;
  return markOf(entry, xOf, xOf(now), view.width, 1, -1, 0, 0);
}

function markOf(
  { item, profile, text, nameWidth: whole }: Entry,
  xOf: (at: Moment) => number,
  dotX: number,
  width: number,
  opacity: number,
  lane: number,
  y: number,
  nameOpacity: number,
  nameInset = NAME_INSET_PX,
  size = 1,
  nameSize = 1,
  pastDot = 0,
): Mark | null {
  const nameWidth = whole * nameSize;
  const points = pointsOf(profile, xOf, dotX);
  let left = points[0].x;
  let right = Math.min(dotX, points[points.length - 1].x);
  left = Math.min(left, right);
  const length = right - left;
  const middle = (left + right) / 2;
  const tiny = length < MIN_SHAPE_PX;
  if (tiny) {
    // A dot stands at its time, also right at the present. A stretch ends there.
    right = Math.min(profile.span ? dotX : Infinity, middle + MIN_SHAPE_PX / 2);
    left = right - MIN_SHAPE_PX;
  }
  // A wide shape's name keeps to the screen, as far as the shape reaches.
  const seen = points.filter((p) => p.alpha >= SEEN);
  const seenLeft = tiny ? left : Math.min(seen[0].x, right);
  const seenRight = tiny ? right : Math.min(seen[seen.length - 1].x, right);
  let nameLeft = seenLeft + clamp(nameInset - seenLeft, 0, Math.max(0, seenRight + pastDot - seenLeft - nameWidth));
  nameLeft = Math.min(nameLeft, dotX + pastDot - nameWidth);
  const named = nameOpacity >= FAINT;
  if (right < -EDGE_PX && (!named || nameLeft + nameWidth < 0)) return null;
  if (left > width + EDGE_PX && (!named || nameLeft > width)) return null;

  const small = 1 - clamp((length - MIN_SHAPE_PX) / (OPEN_PX - MIN_SHAPE_PX), 0, 1);
  const dot = profile.span ? 0 : small;
  const onScreen = (x: number) => clamp(x, -EDGE_PX, width + EDGE_PX);
  const from = onScreen(left);
  const to = onScreen(right);
  // The shape can be off the screen while its name is still on it.
  const flat = tiny || from === to;
  return {
    item,
    span: profile.span,
    lane,
    y,
    left: from,
    right: to,
    // An end nobody knows still fades, however short: a solid one at the dot would say it is going on.
    stops: flat ? [{ x: from, alpha: profile.fadesBefore ? 0 : 1 }, { x: to, alpha: profile.fadesAfter ? 0 : 1 }]
      : cut(profile.span && !profile.fadesBefore && !profile.fadesAfter ? firmed(points, small) : points, from, to),
    dot,
    center: onScreen((left + right) / 2),
    size,
    opacity,
    name: named ? { text, left: nameLeft, width: nameWidth, opacity: nameOpacity, size: nameSize, ...(pastDot > 0 && { pastDot }) } : null,
  };
}

function pointsOf({ stops, fadesBefore, fadesAfter }: Profile, xOf: (at: Moment) => number, dotX: number): ShapeStop[] {
  let points = stops.map(({ at, alpha }) => ({ x: xOf(at), alpha }));
  // Still going, and nobody knows since when: the dot is its one known end.
  if (fadesBefore && points[0].x > dotX) points = [{ x: dotX, alpha: 1 }];
  if (fadesBefore) {
    const begin = points[0].x;
    points.unshift(...FADE.map(([t, alpha]) => ({ x: begin - t * UNKNOWN_FADE_PX, alpha })));
  }
  if (fadesAfter) {
    // It fades out completely before the dot. Reaching it would say the span is still going.
    const end = points[points.length - 1].x;
    const room = clamp(dotX - end, 0, UNKNOWN_FADE_PX);
    points.push(...FADE.toReversed().map(([t, alpha]) => ({ x: end + t * room, alpha })));
  }
  return points;
}
/** From nothing, in shares of the fade's length, up to the solid part. */
const FADE = [[1, 0], [0.8, 0.1], [0.6, 0.35], [0.4, 0.65], [0.2, 0.9]] as const;

/** A span too small for its slopes to be seen is solid, and they appear as it grows. */
const firmed = (points: readonly ShapeStop[], small: number): readonly ShapeStop[] =>
  small === 0 ? points : points.map(({ x, alpha }) => ({ x, alpha: alpha + (1 - alpha) * small }));

/** The part of a shape between two places, with its strength at both. */
function cut(points: readonly ShapeStop[], left: number, right: number): ShapeStop[] {
  const at = (x: number) => {
    const i = points.findIndex((p) => p.x >= x);
    if (i < 0) return points[points.length - 1].alpha;
    if (i === 0) return points[0].alpha;
    const [a, b] = [points[i - 1], points[i]];
    const t = b.x === a.x ? 1 : (x - a.x) / (b.x - a.x);
    return a.alpha * (1 - t) + b.alpha * t;
  };
  return [
    { x: left, alpha: at(left) },
    ...points.filter((p) => p.x > left && p.x < right),
    { x: right, alpha: at(right) },
  ];
}

/** What a group holds right now, in time order. */
export const membersOf = (prepared: Prepared, group: Group, view: View, now: Moment): Item[] =>
  entriesIn(prepared, group, view, now).map((entry) => entry.item);

export function entriesIn({ counted }: Prepared, group: Group, view: View, now: Moment): Entry[] {
  const { state } = whereabouts(counted, view.secPerPx, now);
  return group.ranges.toSorted((a, b) => a[0] - b[0]).flatMap(([first, end]) =>
    counted.slice(first, end).filter((_, i) => state[first + i] === IN_GROUP));
}

/** What `more` counts. */
export function moreItems(prepared: Prepared, view: View, now: Moment): Item[] {
  const { state } = whereabouts(prepared.own, view.secPerPx, now);
  return prepared.own
    .filter((entry, i) => state[i] === ACROSS && missed(entry, view.secPerPx) > 0 && pxOnScreen(entry, view, now) > 0)
    .map((entry) => entry.item);
}
