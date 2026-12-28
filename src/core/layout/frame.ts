// The fast half: run it every frame. It only moves, fades, and cuts to the screen what prepare()
// decided. Every coordinate it gives is on the screen or a little past its edge.

import { add, diffSeconds, type Moment, type View } from "../time";
import { gather } from "./groups";
import type { Window } from "./lanes";
import type { Entry, Item, Prepared } from "./prepare";
import type { Profile } from "./profile";
import { FADE_ZOOM, GROUP_SPACING_PX, MIN_SHAPE_PX, NAME_INSET_PX, UNKNOWN_FADE_PX } from "./tuning";

export interface ShapeStop {
  readonly x: number;
  /** 0 to 1, before the mark's opacity. */
  readonly alpha: number;
}

export interface Mark {
  readonly item: Item;
  readonly span: boolean;
  readonly lane: number;
  /** Px from the line, negative above it. The name's baseline is NAME_RISE_PX above it. */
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
  readonly count: number;
  /** The middle of the number, or of a plain dot when it holds one. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly opacity: number;
  /** Its members, for `membersOf`. */
  readonly first: number;
  readonly end: number;
}

export interface Layout {
  readonly marks: readonly Mark[];
  readonly groups: readonly Group[];
  /** How many of the person's own reach across this view with no lane left for them. */
  readonly more: { readonly count: number; readonly y: number; readonly opacity: number } | null;
}

/** Shapes are cut here, past the screen's edge. A canvas gradient fails on very large numbers. */
const EDGE_PX = 40;
/** Weaker than this cannot be seen. */
const FAINT = 0.004;
/** From this width an event is a stretch and no longer a dot. */
const OPEN_PX = 3 * MIN_SHAPE_PX;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ramp = (ratio: number) => clamp(Math.log(ratio) / Math.log(FADE_ZOOM), 0, 1);

/** Fades in and out inside the window, so nothing is ever drawn where it would not fit. */
const strength = (window: Window | null, zoom: number) =>
  window ? Math.min(ramp(zoom / window.closest), ramp(window.widest / zoom)) : 0;

/** Where each own item is at a zoom. Exactly one of these holds for each, whatever the zoom. */
const SHOWN = 0;
const IN_GROUP = 1;
/** Hidden, and too long on the screen to stand at one place. */
const ACROSS = 2;

interface Whereabouts {
  readonly state: Uint8Array;
  /** 0 to 1: how fully it has arrived in its group or in `more`. An item is all gone from one place before it shows in another's count. */
  readonly weight: Float64Array;
}

function whereabouts({ own }: Prepared, zoom: number, now: number): Whereabouts {
  const state = new Uint8Array(own.length);
  const weight = new Float64Array(own.length);
  own.forEach(({ place, from, to, anchor }, i) => {
    const hidden = 2 * (1 - strength(place?.shape ?? null, zoom)) - 1;
    if (hidden <= 0) return;
    // What stands at the dot leaves its group behind as now moves on.
    const seconds = from < now ? Math.min(to, now) - from : now - anchor;
    const long = 2 * ramp(seconds / zoom / GROUP_SPACING_PX) - 1;
    state[i] = long <= 0 ? IN_GROUP : ACROSS;
    weight[i] = hidden * Math.abs(long);
  });
  return { state, weight };
}

/** How much of the screen an own item covers. What stands at the dot counts as a little stretch before it. */
function pxOnScreen({ from, to }: Entry, { secPerPx, width }: View, center: number, now: number): number {
  const x = (time: number) => width / 2 + (time - center) / secPerPx;
  const right = x(Math.min(to, now));
  const left = Math.min(x(Math.min(from, now)), right - EDGE_PX);
  return Math.min(right, width) - Math.max(left, 0);
}

export function layout(prepared: Prepared, view: View, now: Moment): Layout {
  const { own, ownTimes, history, rows, epoch } = prepared;
  const { center, secPerPx: zoom, width } = view;
  const xOf = (at: Moment) => width / 2 + diffSeconds(at, center) / zoom;
  const dotX = xOf(now);
  // Times as `prepared` counts them.
  const nowTime = diffSeconds(now, epoch);
  const centerTime = diffSeconds(center, epoch);
  const reach = (width / 2 + UNKNOWN_FADE_PX + EDGE_PX) * zoom;

  const marks: Mark[] = [];
  const show = (entry: Entry, laneRows: readonly number[]) => {
    const { place } = entry;
    if (!place || Math.min(entry.from, nowTime) > centerTime + reach || entry.to < centerTime - reach - entry.nameWidth * zoom) return;
    const opacity = strength(place.shape, zoom);
    if (opacity < FAINT) return;
    const mark = markOf(entry, xOf, dotX, width, opacity, place.lane, laneRows[place.lane], strength(place.name, zoom));
    if (mark) marks.push(mark);
  };
  for (const entry of history) show(entry, rows.history);
  for (const entry of own) show(entry, rows.own);

  const { state, weight: hidden } = whereabouts(prepared, zoom, nowTime);
  const weights = new Float64Array(own.length + 1);
  const counts = new Uint32Array(own.length + 1);
  let acrossCount = 0;
  let acrossWeight = 0;
  own.forEach((entry, i) => {
    weights[i + 1] = weights[i] + (state[i] === IN_GROUP ? hidden[i] : 0);
    counts[i + 1] = counts[i] + Number(state[i] === IN_GROUP);
    if (state[i] !== ACROSS) return;
    const px = pxOnScreen(entry, view, centerTime, nowTime);
    if (px <= 0) return;
    acrossWeight += hidden[i] * Math.min(1, px / EDGE_PX);
    acrossCount += 1;
  });

  const groups: Group[] = [];
  const half = (width / 2 + EDGE_PX) * zoom;
  const weight = (first: number, end: number) => weights[end] - weights[first];
  for (const g of gather(prepared.tree, zoom, centerTime - half, centerTime + half, ownTimes, weight)) {
    const count = counts[g.end] - counts[g.first];
    if (count === 0 || g.opacity < FAINT) continue;
    const groupWidth = Math.max(MIN_SHAPE_PX, String(count).length * prepared.digitWidth);
    const x = Math.min(xOf(add(epoch, g.center)), dotX - groupWidth / 2);
    if (x < -EDGE_PX || x > width + EDGE_PX) continue;
    groups.push({ count, x, y: rows.groups, width: groupWidth, opacity: g.opacity, first: g.first, end: g.end });
  }

  return {
    marks,
    groups,
    more: acrossCount > 0 ? { count: acrossCount, y: rows.more, opacity: Math.min(1, acrossWeight) } : null,
  };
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
): Mark | null {
  const points = pointsOf(profile, xOf, dotX);
  let left = points[0].x;
  let right = Math.min(dotX, points[points.length - 1].x);
  left = Math.min(left, right);
  const length = right - left;
  const middle = (left + right) / 2;
  const tiny = length < MIN_SHAPE_PX;
  if (tiny) {
    right = Math.min(dotX, middle + MIN_SHAPE_PX / 2);
    left = right - MIN_SHAPE_PX;
  }
  // A wide shape's name keeps to the screen, as far as the shape reaches.
  let nameLeft = left + clamp(NAME_INSET_PX - left, 0, Math.max(0, right - left - nameWidth));
  nameLeft = Math.min(nameLeft, dotX - nameWidth);
  const named = nameOpacity >= FAINT;
  if (right < -EDGE_PX && (!named || nameLeft + nameWidth < 0)) return null;
  if (left > width + EDGE_PX && (!named || nameLeft > width)) return null;

  const dot = profile.span ? 0 : 1 - clamp((length - MIN_SHAPE_PX) / (OPEN_PX - MIN_SHAPE_PX), 0, 1);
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
    stops: flat ? [{ x: from, alpha: 1 }, { x: to, alpha: 1 }] : cut(points, from, to),
    dot,
    center: onScreen((left + right) / 2),
    opacity,
    name: named ? { text, left: nameLeft, width: nameWidth, opacity: nameOpacity } : null,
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
export function membersOf(prepared: Prepared, group: Group, view: View, now: Moment): Item[] {
  const { state } = whereabouts(prepared, view.secPerPx, diffSeconds(now, prepared.epoch));
  return prepared.own.slice(group.first, group.end)
    .filter((_, i) => state[group.first + i] === IN_GROUP)
    .map((entry) => entry.item);
}

/** What `more` counts. */
export function moreItems(prepared: Prepared, view: View, now: Moment): Item[] {
  const nowTime = diffSeconds(now, prepared.epoch);
  const { state } = whereabouts(prepared, view.secPerPx, nowTime);
  const center = diffSeconds(view.center, prepared.epoch);
  return prepared.own
    .filter((entry, i) => state[i] === ACROSS && pxOnScreen(entry, view, center, nowTime) > 0)
    .map((entry) => entry.item);
}
