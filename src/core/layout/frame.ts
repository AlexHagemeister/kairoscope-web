// The fast half: run it every frame. It only moves, fades, and cuts to the screen what prepare()
// decided. Every coordinate it gives is on the screen or a little past its edge.

import { compare, diffSeconds, earliest, type Moment, type View } from "../time";
import { gather, type Range } from "./groups";
import type { Window } from "./lanes";
import { stacksAt, strengthAt, type Stack, type Taken } from "./pictures";
import { shareInside } from "./inside";
import { MORE_DIGITS, type Entry, type Inset, type Item, type Prepared } from "./prepare";
import { SEEN, type Profile } from "./profile";
import { CORNER_FADE_PX, EVENT_LEAVES_SCREENS, FADE_ZOOM, GROUP_SPACING_PX, LOOSE_SECONDS, MIN_SHAPE_PX, NAME_INSET_PX, OVER_YIELDS_SCREENS, PHONE_PX, RING_PAD_PX, RING_PX, SPAN_YIELDS_SCREENS, UNKNOWN_FADE_PX } from "./tuning";

export interface ShapeStop {
  readonly x: number;
  /** 0 to 1, before the mark's opacity. */
  readonly alpha: number;
}

export interface Mark {
  readonly item: Item;
  readonly span: boolean;
  readonly lane: number;
  /** Px from the line: below it for a person's own, and negative, above it, for history. The name's baseline is NAME_RISE_PX above it on either side. */
  readonly y: number;
  /** The shape's ends. */
  readonly left: number;
  readonly right: number;
  /** How strong it is along its length, left to right. Never empty. */
  readonly stops: readonly ShapeStop[];
  /**
   * 1 when an event is too small on the screen to have a length and is drawn as a dot at `center`, 0
   * when it is drawn as its stops, and in between while it opens up. Always 0 for a span.
   */
  readonly dot: number;
  readonly center: number;
  /** For all of it, name included. */
  readonly opacity: number;
  readonly name: { readonly text: string; readonly left: number; readonly width: number; readonly opacity: number } | null;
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
  /** From the first to the last of what it holds. */
  readonly left: number;
  readonly right: number;
  readonly opacity: number;
  /** Its members, for `membersOf`: ranges of `Prepared.own`. Empty when passing. */
  readonly ranges: readonly Range[];
}

export interface Layout {
  readonly marks: readonly Mark[];
  readonly groups: readonly Group[];
  /** The person's photos, those that lie under others first. */
  readonly stacks: readonly Stack[];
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
/** From this width an event is a stretch and no longer a dot, and a span shows its slopes. */
const OPEN_PX = 3 * MIN_SHAPE_PX;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** Runs for every entry in every frame, and nearly all are past one end of the fade or the other. */
const ramp = (ratio: number) => (ratio <= 1 ? 0 : ratio >= FADE_ZOOM ? 1 : Math.log(ratio) / Math.log(FADE_ZOOM));

/** Fades in and out inside the window, so nothing is ever drawn where it would not fit. */
const strength = (window: Window | null, zoom: number) =>
  window ? Math.min(ramp(zoom / window.closest), ramp(window.widest / zoom)) : 0;

/** Where each own item is at a zoom. 0 when it shows, and otherwise one of these. */
const IN_GROUP = 1;
/** Hidden, and too long on the screen to stand at one place. */
const ACROSS = 2;

/**
 * How much an entry that is ACROSS has to be counted, 0 to 1: a person looking at its time would expect
 * it here. What is wide for that is hidden only while you are far inside it, and shows from further out.
 * An event that no lane has room for is counted in a group there.
 */
function missed({ item, place, profile, length, pictured }: Entry, zoom: number): number {
  // One dated to the day never leaves by itself, so where its picture has gone it is in its lane or counted.
  if (pictured !== null && length <= LOOSE_SECONDS) return 1;
  if (place ? zoom > place.shape.closest * FADE_ZOOM : profile.span) return 1;
  const screens = length / (PHONE_PX * zoom);
  const most = !profile.span ? (place || pictured !== null ? 1 : EVENT_LEAVES_SCREENS) : item.timing.end === "ongoing" ? SPAN_YIELDS_SCREENS : OVER_YIELDS_SCREENS;
  return ramp((most * FADE_ZOOM) / screens);
}

interface Whereabouts {
  /** 0 to 1: how strongly it shows in its lane. */
  readonly shown: Float64Array;
  readonly state: Uint8Array;
  /** 0 to 1: how fully it has arrived in its group or in `more`. It starts to be counted once it is half gone from its lane. */
  readonly weight: Float64Array;
}

function whereabouts({ own }: Prepared, zoom: number, now: Moment): Whereabouts {
  const shown = new Float64Array(own.length);
  const state = new Uint8Array(own.length);
  const weight = new Float64Array(own.length);
  // A plain loop, here and in `layout`: with thousands of entries in every frame it is worth it.
  for (let i = 0; i < own.length; i++) {
    const { place, from, to, anchor, pictured } = own[i];
    shown[i] = strength(place && place.shape, zoom);
    const hidden = 2 * (1 - shown[i] - (pictured === null ? 0 : strengthAt(zoom, { closest: pictured }))) - 1;
    if (hidden <= 0) continue;
    // What stands at the dot leaves its group behind as now moves on.
    const seconds = compare(from, now) < 0 ? diffSeconds(earliest(to, now), from) : diffSeconds(now, anchor);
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
  const { own, history, rows } = prepared;
  const { center, secPerPx: zoom, width } = view;
  const xOf = (at: Moment) => width / 2 + diffSeconds(at, center) / zoom;
  const dotX = xOf(now);
  const reach = (width / 2 + UNKNOWN_FADE_PX + EDGE_PX) * zoom;

  const marks: Mark[] = [];
  const show = (entry: Entry, laneRows: readonly number[], insets: readonly Inset[], opacity: number) => {
    const { place } = entry;
    if (!place || opacity < FAINT) return;
    // `markOf` drops what is off the screen, by its exact place. Thousands are worth a quick look first.
    const past = reach + entry.nameWidth * zoom;
    if (diffSeconds(center, entry.to) > past || diffSeconds(earliest(entry.from, now), center) > past) return;
    const mark = markOf(entry, xOf, dotX, width, opacity, place.lane, laneRows[place.lane], strength(place.name, zoom), insets[place.lane]);
    if (mark) marks.push(mark);
  };
  for (const entry of history) show(entry, rows.history, [], strength(entry.place && entry.place.shape, zoom));
  const { shown, state, weight: hidden } = whereabouts(prepared, zoom, now);
  for (let i = 0; i < own.length; i++) if (shown[i] >= FAINT) show(own[i], rows.own, rows.insets.own, shown[i]);

  const weights = new Float64Array(own.length + 1);
  const counts = new Uint32Array(own.length + 1);
  let acrossCount = 0;
  let acrossWeight = 0;
  let across: Entry | null = null;
  for (let i = 0; i < own.length; i++) {
    weights[i + 1] = weights[i] + (state[i] === IN_GROUP ? hidden[i] : 0);
    counts[i + 1] = counts[i] + Number(state[i] === IN_GROUP);
    if (state[i] !== ACROSS) continue;
    const entry = own[i];
    const px = pxOnScreen(entry, view, now);
    const counted = missed(entry, zoom);
    if (counted === 0 || px <= 0) continue;
    acrossWeight += hidden[i] * counted * Math.min(1, px / EDGE_PX);
    acrossCount += 1;
    across = entry;
  }

  const countIn = (ranges: readonly Range[]) =>
    ranges.reduce((sum, [first, end]) => sum + counts[end] - counts[first], 0);
  const groups: Group[] = [];
  const numbers: Taken[] = [];
  const half = (width / 2 + EDGE_PX) * zoom;
  const weight = (first: number, end: number) => weights[end] - weights[first];
  for (const g of gather(prepared.tree, zoom, center, half, own, weight)) {
    const holds = countIn(g.ranges);
    const count = holds || countIn(g.passing);
    if (count === 0 || (holds === 0 && g.opacity < FAINT)) continue;
    const groupWidth = count === 1 ? MIN_SHAPE_PX : Math.max(RING_PX, String(count).length * prepared.digitWidth + RING_PAD_PX);
    const x = xOf(g.center);
    const opacity = g.opacity * shareInside(rows.insets.groups, width, x - groupWidth / 2, x + groupWidth / 2);
    numbers.push({ left: x - groupWidth / 2, right: x + groupWidth / 2, opacity });
    if (x < -EDGE_PX || x > width + EDGE_PX || opacity < Math.min(FAINT, g.opacity)) continue;
    const [left, right] = reachOf(holds === 0 ? g.passing : g.ranges, state).map((i) => xOf(own[i].anchor));
    groups.push({
      left: Math.min(left, dotX), right: Math.min(right, dotX),
      count, passing: holds === 0, x, y: rows.groups, width: groupWidth, height: count === 1 ? MIN_SHAPE_PX : RING_PX, opacity,
      ranges: holds === 0 ? [] : g.ranges,
    });
  }

  return {
    marks,
    groups,
    stacks: rows.pictures && prepared.pictures ? stacksAt(prepared.pictures, view, rows.pictures, numbers, rows.insets.groups) : [],
    more: across && {
      count: acrossCount,
      name: acrossCount === 1 && rows.moreNames ? (across as Entry).text : null,
      width: acrossCount === 1 && rows.moreNames ? 4 * prepared.digitWidth + (across as Entry).nameWidth : MORE_DIGITS * prepared.digitWidth,
      left: rows.moreLeft,
      y: rows.more,
      opacity: Math.min(1, acrossWeight),
    },
  };
}

/** The first and last member that is really in the group: others in its ranges may show by themselves. */
function reachOf(ranges: readonly Range[], state: Uint8Array): [number, number] {
  let first = ranges.reduce((least, range) => Math.min(least, range[0]), Infinity);
  let last = ranges.reduce((most, range) => Math.max(most, range[1]), 0) - 1;
  while (first < last && state[first] !== IN_GROUP) first++;
  while (last > first && state[last] !== IN_GROUP) last--;
  return [first, last];
}

/** Where an entry falls on the line itself, whether or not it shows in a lane. Null when it is off the screen. */
export function trace(entry: Entry, view: View, now: Moment): Mark | null {
  const xOf = (at: Moment) => view.width / 2 + diffSeconds(at, view.center) / view.secPerPx;
  return markOf(entry, xOf, xOf(now), view.width, 1, -1, 0, 0);
}

function markOf(
  { item, profile, text, nameWidth }: Entry,
  xOf: (at: Moment) => number,
  dotX: number,
  width: number,
  opacity: number,
  lane: number,
  y: number,
  nameOpacity: number,
  inset: Inset = { left: 0, right: 0 },
): Mark | null {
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
  let nameLeft = seenLeft + clamp(Math.max(NAME_INSET_PX, inset.left) - seenLeft, 0, Math.max(0, seenRight - seenLeft - nameWidth));
  nameLeft = Math.min(nameLeft, dotX - nameWidth);
  const nameShown = nameOpacity * shareInside(inset, width, nameLeft, nameLeft + nameWidth);
  const named = nameShown >= FAINT;
  const [low, high] = [inset.left || -EDGE_PX, width - (inset.right || -EDGE_PX)];
  if (right < low && (!named || nameLeft + nameWidth < 0)) return null;
  if (left > high && (!named || nameLeft > width)) return null;

  const small = 1 - clamp((length - MIN_SHAPE_PX) / (OPEN_PX - MIN_SHAPE_PX), 0, 1);
  const dot = profile.span ? 0 : small;
  // A dot goes whole, and its name with it. A stretch is cut.
  const share = 1 - dot * (1 - shareInside(inset, width, left, right));
  if (share < FAINT) return null;
  const onScreen = (x: number) => clamp(x, low, high);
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
      : cut(profile.span && !profile.fadesBefore && !profile.fadesAfter ? firmed(points, small) : points, from, to, inset.left > 0 && left < inset.left, inset.right > 0 && right > width - inset.right),
    dot,
    center: onScreen((left + right) / 2),
    opacity: opacity * share,
    name: named ? { text, left: nameLeft, width: nameWidth, opacity: nameShown } : null,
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

/** The part of a shape between two places, with its strength at both. Cut beside a button and not at the screen's edge, it fades there. */
function cut(points: readonly ShapeStop[], left: number, right: number, fadesLeft: boolean, fadesRight: boolean): ShapeStop[] {
  const at = (x: number) => {
    const i = points.findIndex((p) => p.x >= x);
    if (i < 0) return points[points.length - 1].alpha;
    if (i === 0) return points[0].alpha;
    const [a, b] = [points[i - 1], points[i]];
    const t = b.x === a.x ? 1 : (x - a.x) / (b.x - a.x);
    return a.alpha * (1 - t) + b.alpha * t;
  };
  const part = [
    { x: left, alpha: at(left) },
    ...points.filter((p) => p.x > left && p.x < right),
    { x: right, alpha: at(right) },
  ];
  if (!fadesLeft && !fadesRight) return part;
  const share = (x: number) => Math.min(1, fadesLeft ? (x - left) / CORNER_FADE_PX : 1, fadesRight ? (right - x) / CORNER_FADE_PX : 1);
  const bends = [left + CORNER_FADE_PX, right - CORNER_FADE_PX].filter((x, i) => (i === 0 ? fadesLeft : fadesRight) && x > left && x < right);
  return [...part, ...bends.map((x) => ({ x, alpha: at(x) }))].sort((a, b) => a.x - b.x).map(({ x, alpha }) => ({ x, alpha: alpha * share(x) }));
}

/** What a group holds right now, in time order. */
export const membersOf = (prepared: Prepared, group: Group, view: View, now: Moment): Item[] =>
  entriesIn(prepared, group, view, now).map((entry) => entry.item);

export function entriesIn(prepared: Prepared, group: Group, view: View, now: Moment): Entry[] {
  const { state } = whereabouts(prepared, view.secPerPx, now);
  return group.ranges.toSorted((a, b) => a[0] - b[0]).flatMap(([first, end]) =>
    prepared.own.slice(first, end).filter((_, i) => state[first + i] === IN_GROUP));
}

/** What `more` counts. */
export function moreItems(prepared: Prepared, view: View, now: Moment): Item[] {
  const { state } = whereabouts(prepared, view.secPerPx, now);
  return prepared.own
    .filter((entry, i) => state[i] === ACROSS && missed(entry, view.secPerPx) > 0 && pxOnScreen(entry, view, now) > 0)
    .map((entry) => entry.item);
}
