// Gives each item one lane, for good, and the zooms at which it shows there.
//
// Everything is worked out in time and zoom, never in what is on the screen. Two neighbors in a lane
// run into each other at one exact zoom, because the further out you are the more time a name
// covers. So each item has a window of zooms, and moving along the line changes nothing.
//
// Zoom is seconds per px, so larger is further out. `dot` is now.
//
// A name grows as one goes closer (size.ts). So it is fitted for the size it has at each zoom, as if it did
// not have to swell out of the line first, and were its smallest where its window begins. It grows more slowly than the room beside it, so two that stand apart where the
// later of them comes in stand apart from there on.

import { compare, diffSeconds, type Moment } from "../time";
import { fittedAt, largestOf, type Stature } from "./size";
import { GAP_PX, LEAST_WINDOW, MAX_NAME_PX, MIN_SHAPE_PX, type Growth } from "./tuning";

/** Shows when closest < zoom <= widest. */
export interface Window {
  closest: number;
  widest: number;
}

export interface Request {
  /** Where the shape begins and ends in time. */
  readonly from: Moment;
  readonly to: Moment;
  /** Px it reaches past those, for ends that fade out. */
  readonly before: number;
  readonly after: number;
  /** At a size of 1. */
  readonly nameWidth: number;
  /** Where the name starts: the first part of the shape that can be seen. */
  readonly nameFrom: Moment;
  /** The zooms at which it is in scale. */
  readonly scale: Window;
  readonly stature: Stature;
  /** Only lanes below this one. */
  readonly lanes: number;
}

export interface Place {
  readonly lane: number;
  readonly shape: Window;
  /** Within `shape`. Null when there is never room for the name. */
  name: Window | null;
}

export interface Placed extends Place {
  readonly request: Request;
}

const LEFT = MIN_SHAPE_PX + GAP_PX / 2;
const RIGHT = MIN_SHAPE_PX / 2 + GAP_PX / 2;
const FAR_REACH = 2 * (MAX_NAME_PX + RIGHT);

/** The zooms anyone can reach, for comparing windows. */
const CLOSEST = 1e-5;
const WIDEST = 1e17;
const size = ({ closest, widest }: Window) =>
  Math.max(0, Math.log(Math.min(widest, WIDEST) / Math.max(closest, CLOSEST)));

/** Two things stand apart at a zoom when `gap` seconds are as many px there as this: `pad`, and the names at their sizes. */
interface Need {
  readonly gap: number;
  readonly pad: number;
  /** The widths of the names that have to fit, at a size of 1. 0 for one that does not count. */
  readonly first: number;
  readonly second: number;
}

/**
 * What it takes for two items not to touch, `a` beginning no later than `b`: as they are, with the name of
 * one of them, and with both.
 * A name starts at its shape and runs to the right, but never past the dot, so close to now it
 * gets pushed left. Later on there is only more room, so an answer from an older `now` stays safe.
 */
function needs(a: Request, b: Request, dot: Moment) {
  const left = LEFT + b.before;
  const right = RIGHT + a.after;
  const shapes: Need = { gap: diffSeconds(b.from, a.to), pad: left + right, first: 0, second: 0 };
  const nameOfA: Need = { gap: diffSeconds(b.from, a.nameFrom), pad: RIGHT + left, first: a.nameWidth, second: 0 };
  const nameOfB: Need = { gap: diffSeconds(dot, a.to), pad: GAP_PX + right, first: 0, second: b.nameWidth };
  const names: Need = { gap: diffSeconds(dot, a.nameFrom), pad: GAP_PX + RIGHT, first: a.nameWidth, second: b.nameWidth };
  return { shapes, nameOfA, nameOfB, names };
}

type Size = (zoom: number) => number;
const NO_NAME: Size = () => 0;

/** Two zooms that are the same can differ in their last digit, and leave no sliver between them. */
const SAME = 1 - 1e-9;
/** Each round comes closer from the safe side, so a few are enough. */
const ROUNDS = 5;
/** The furthest zoom at which they stand apart. 0 when they overlap in time. Only what is inside `during` matters, and past its ends any answer there will do. */
function apartFrom(all: readonly Need[], first: Size, second: Size, during: Window, { growth, most }: Lane): number {
  let zoom = Infinity;
  for (const { gap, pad, first: a, second: b } of all) {
    if (gap <= 0) return 0;
    let one = gap / (pad + most * (a + b));
    if (a + b > 0 && one < during.widest) {
      // Two that just fit at the far end do, though the rounds below would stop a hair before it.
      const { widest } = during;
      if (gap / widest >= (pad + a * first(widest) + b * second(widest)) * SAME) continue;
      const furthest = gap / (pad + growth.smallest * (a + b));
      if (furthest <= during.closest) one = furthest;
      else for (let i = 0; i < ROUNDS; i++) one = gap / (pad + a * first(one) + b * second(one));
    }
    zoom = Math.min(zoom, one);
  }
  return zoom;
}

/** Something in a lane that a name there has to keep clear of. */
interface Near {
  readonly during: Window;
  readonly needs: readonly Need[];
  /** The name is the first of the two. */
  readonly isFirst: boolean;
  /** The size of the other's name. */
  readonly other: Size;
}

/** Whether `a` begins after `b`. */
const later = (a: Request, b: Request) => compare(a.from, b.from) > 0;

/** The parts of `window` that no blocked window covers. */
function gaps(window: Window, blocked: Window[]): Window[] {
  const free: Window[] = [];
  let { closest } = window;
  for (const block of blocked.sort((a, b) => a.closest - b.closest)) {
    if (block.closest >= window.widest) break;
    if (block.closest > closest) free.push({ closest, widest: block.closest });
    closest = Math.max(closest, block.widest);
  }
  if (closest < window.widest) free.push({ closest, widest: window.widest });
  return free.filter(({ closest: c, widest: w }) => w >= c * LEAST_WINDOW);
}

/** Whether a name of that size would touch it there. */
const touches = ({ needs: all, isFirst, other }: Near, zoom: number, mine: number) => {
  const its = other(zoom);
  return all.some(({ gap, pad, first, second }) => gap / zoom < (pad + first * (isFirst ? mine : its) + second * (isFirst ? its : mine)) * SAME);
};

/** The parts of `window` in which a name has room. It comes in at the far end of each, at its smallest. */
function nameGaps({ closest, widest }: Window, near: readonly Near[], stature: Stature, lane: Lane): Window[] {
  const { growth } = lane;
  const free: Window[] = [];
  const smallest: Size = () => growth.smallest;
  let from = widest;
  /** What it stands beside, but would touch if it grew more there because it is about to leave. */
  let tight: Near[] = [];
  const leave = (at: number) => {
    let gone = at;
    // From the closest one outward, since leaving further out it is larger there too.
    for (const one of tight.toReversed()) {
      const zoom = one.during.widest;
      if (zoom > gone && touches(one, zoom, fittedAt(zoom, { from, gone }, stature, growth))) gone = zoom;
    }
    if (gone < from) free.push({ closest: gone, widest: from });
    tight = [];
  };
  // The one that comes in furthest out first: what is there already decides where the name can begin, and what comes in later whether it can stay.
  for (const one of near.toSorted((a, b) => b.during.widest - a.during.widest)) {
    const { during, needs: all, isFirst, other } = one;
    if (from <= closest || during.widest <= closest) break;
    if (during.closest >= from) continue;
    if (during.widest < from * SAME) {
      const staying = fittedAt(during.widest, { from, gone: 0 }, stature, growth);
      if (!touches(one, during.widest, staying)) {
        if (touches(one, during.widest, staying * growth.passing)) tight.push(one);
        continue;
      }
      leave(during.widest);
      from = during.widest;
    }
    const apart = apartFrom(all, isFirst ? smallest : other, isFirst ? other : smallest, { closest: during.closest, widest: from }, lane);
    if (apart < from * SAME) {
      from = Math.max(apart, during.closest);
      tight = [];
    }
  }
  if (closest < from) leave(closest);
  return free.filter(({ closest: c, widest: w }) => w >= c * LEAST_WINDOW);
}

const largest = (windows: Window[]) =>
  windows.reduce<Window | null>((best, w) => (best && size(best) >= size(w) ? best : w), null);

/**
 * The items in one lane, sorted so that only neighbors are looked at. Items that leave at about the
 * same zoom all show together just before it, so among them none overlap, and one order fits both ends.
 */
export class Lane {
  private readonly tiers = new Map<number, Placed[]>();

  /** The most any name can be. */
  readonly most: number;

  constructor(private readonly dot: Moment, readonly growth: Growth) {
    this.most = largestOf(growth);
  }

  add(placed: Placed) {
    const key = Math.floor(Math.log2(placed.shape.widest));
    const tier = this.tiers.get(key);
    if (!tier) this.tiers.set(key, [placed]);
    else tier.splice(firstIndex(tier, (p) => later(p.request, placed.request)), 0, placed);
  }

  remove(placed: Placed) {
    for (const tier of this.tiers.values()) {
      const i = tier.indexOf(placed);
      if (i >= 0) tier.splice(i, 1);
    }
  }

  /** The zooms at which the shape of `request` would touch something here, and what its name has to keep clear of. */
  blocks(request: Request, skip?: Placed): { shape: Window[]; name: Near[] } {
    const { growth, most } = this;
    const shape: Window[] = [];
    const name: Near[] = [];
    const block = (from: number, during: Window) => {
      if (from < during.widest * SAME) shape.push({ closest: Math.max(from, during.closest), widest: during.widest });
    };
    const keepClear = (during: Window, all: readonly Need[], isFirst: boolean, other: Size) => {
      if (all.some(({ gap, pad, first, second }) => gap < during.widest * (pad + most * (first + second)))) name.push({ during, needs: all, isFirst, other });
    };
    for (const [key, tier] of this.tiers) {
      const reach = FAR_REACH * most * 2 ** (key + 1);
      for (let i = firstIndex(tier, ({ request: r }) => diffSeconds(r.to, request.from) >= -reach); i < tier.length; i++) {
        const other = tier[i];
        if (diffSeconds(other.request.from, request.to) > reach) break;
        if (other === skip) continue;
        const isSecond = later(request, other.request);
        const [a, b] = isSecond ? [other.request, request] : [request, other.request];
        // Most are far apart, even if both were as large as can be.
        if (diffSeconds(b.from, a.to) >= other.shape.widest * (LEFT + RIGHT + GAP_PX + b.before + a.after + most * (a.nameWidth + b.nameWidth))) continue;
        const { shapes, nameOfA, nameOfB, names } = needs(a, b, this.dot);
        const [mine, its] = isSecond ? [nameOfB, nameOfA] : [nameOfA, nameOfB];
        block(apartFrom([shapes], NO_NAME, NO_NAME, other.shape, this), other.shape);
        keepClear(other.shape, [shapes, mine], !isSecond, NO_NAME);
        if (!other.name) continue;
        const { name: { widest, closest }, request: { stature } } = other;
        const size: Size = (zoom) => fittedAt(zoom, { from: widest, gone: closest }, stature, growth);
        block(apartFrom([shapes, its], size, size, other.name, this), other.name);
        keepClear(other.name, [shapes, nameOfA, nameOfB, names], !isSecond, size);
      }
    }
    return { shape, name };
  }
}

/** The first index where `test` holds, in a list where it holds from some point on. */
function firstIndex<T>(list: readonly T[], test: (item: T) => boolean): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (test(list[middle])) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * Places items in the order given, so the first ones get the best of the room. A later one never
 * takes anything from an earlier one, or from what is already in `lanes`. Null means there is no
 * zoom with room for it.
 */
export function assignLanes(
  requests: readonly Request[],
  { needName, scaleIn = (scale) => scale, dot, growth }: {
    /** Leave out an item whenever its name does not fit. */
    needName: boolean;
    /** The zooms at which an item may take a lane, when that is not the same in all of them. */
    scaleIn?: (scale: Window, lane: number) => Window;
    dot: Moment;
    growth: Growth;
  },
  lanes: Lane[],
): (Placed | null)[] {
  return requests.map((request): Placed | null => {
    let best: Placed | null = null;
    let bestScore = 0;
    for (let lane = 0; lane < request.lanes; lane++) {
      const blocks = (lanes[lane] ??= new Lane(dot, growth)).blocks(request);
      for (const free of gaps(scaleIn(request.scale, lane), blocks.shape)) {
        // Lower lanes win ties, so a sparse life stays close to the line. What a lane adds must not break them.
        const inScale = (w: Window) => size({ closest: Math.max(w.closest, request.scale.closest), widest: Math.min(w.widest, request.scale.widest) });
        // Not even with its name all the way through it.
        if (3 * inScale(free) <= bestScore + 1e-9) continue;
        const name = largest(nameGaps(free, blocks.name, request.stature, lanes[lane]));
        const shape = needName ? name : free;
        if (!shape) continue;
        const score = inScale(shape) + 2 * (name ? inScale(name) : 0);
        if (score > bestScore + 1e-9) {
          best = { request, lane, shape: { ...shape }, name: name && { ...name } };
          bestScore = score;
        }
      }
    }
    if (best) lanes[best.lane].add(best);
    return best;
  });
}

/**
 * Zoomed in past their scale, keeps items on for as long as their lane is free, the first ones
 * first, down to the zoom `until` gives. Run it before anything of lower rank gets a lane.
 */
export function stayWhenClose(places: readonly Placed[], lanes: readonly Lane[], until: (request: Request) => number = () => 0) {
  for (const placed of places) {
    const { shape, name } = placed;
    const least = until(placed.request);
    if (shape.closest <= least) continue;
    const lane = lanes[placed.lane];
    const blocks = lane.blocks(placed.request, placed);
    shape.closest = blocks.shape.reduce((edge, b) => (b.closest < shape.closest ? Math.max(edge, Math.min(b.widest, shape.closest)) : edge), least);
    if (!name) continue;
    const [first] = nameGaps({ closest: shape.closest, widest: name.widest }, blocks.name, placed.request.stature, lane);
    if (first?.widest === name.widest) name.closest = Math.min(name.closest, first.closest);
  }
}

/** The same the other way: zoomed out, a shape outlasts its name for as long as its lane is free, out to `widest`. */
export function stayWhenFar(places: readonly Placed[], lanes: readonly Lane[], widest: number) {
  for (const placed of places) {
    const { shape } = placed;
    const lane = lanes[placed.lane];
    // A lane keeps its items by where they end, so this one leaves it and comes back.
    lane.remove(placed);
    shape.widest = lane.blocks(placed.request).shape.reduce(
      (edge, b) => (b.widest > shape.widest ? Math.min(edge, Math.max(b.closest, shape.widest)) : edge), widest);
    lane.add(placed);
  }
}
