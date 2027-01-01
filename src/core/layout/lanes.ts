// Gives each item one lane, for good, and the zooms at which it shows there.
//
// Everything is worked out in time and zoom, never in what is on the screen. Two neighbors in a lane
// run into each other at one exact zoom, because the further out you are the more time a name
// covers. So each item has a window of zooms, and moving along the line changes nothing.
//
// Zoom is seconds per px, so larger is further out. `dot` is now.
//
// A name grows as one goes closer (size.ts). So it is fitted for the size it has at each zoom, as if it did not have
// to swell out of the line first. It grows more slowly than the room beside it, so two that stand apart where the
// later of them comes in stand apart from there on.

import { compare, diffSeconds, type Moment } from "../time";
import { fittedAt, type Sizes } from "./size";
import { DOT_PX, GAP_PX, GROWN_ZOOM, HAIR_PAD_PX, HAND_ZOOM, HANG_GAP_PX, LEAST_WINDOW, MAX_NAME_PX, MIN_SHAPE_PX, LARGEST, SIDEWAYS_NAME_PX } from "./tuning";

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
  /** What it never shows outside of, however free its lane is. */
  readonly limits: Window;
  /** It shows from this zoom or further out, or not at all: what first showed closer in would come as one goes through it. */
  readonly comesBy: number;
  /** Of its name. Nothing in a lane is smaller at the least than the others there. */
  readonly sizes: Sizes;
  /** Only lanes below this one. */
  readonly lanes: number;
  /** Its name hangs centered under it, on a hair that is there only at zooms past this. */
  readonly hair?: number;
  /** How many depths such a name takes, from its own down: two lines can need the room of both. */
  readonly takes?: number;
}

export interface Place {
  readonly lane: number;
  readonly shape: Window;
  /** Within `shape`. Null when there is never room for the name. */
  name: Window | null;
  /** Where there is one lane: the zoom at which it goes as the next one comes, and at which it comes as the one before goes. It has grown unseen until then. */
  gives?: number;
  takes?: number;
}

export interface Placed extends Place {
  readonly request: Request;
}

const LEFT = MIN_SHAPE_PX + GAP_PX / 2;
const RIGHT = MIN_SHAPE_PX / 2 + GAP_PX / 2;
const FAR_REACH = 2 * (Math.max(MAX_NAME_PX, SIDEWAYS_NAME_PX) + RIGHT);

/** The zooms anyone can reach, for comparing windows. */
const CLOSEST = 1e-5;
const WIDEST = 1e17;
const size = ({ closest, widest }: Window) =>
  Math.max(0, Math.log(Math.min(widest, WIDEST) / Math.max(closest, CLOSEST)));

export const within = (a: Window, b: Window): Window => ({ closest: Math.max(a.closest, b.closest), widest: Math.min(a.widest, b.widest) });

/** Two things stand apart at a zoom when `gap` seconds are as many px there as this: `pad`, and the names at their sizes. */
interface Need {
  readonly gap: number;
  readonly pad: number;
  /** The widths of the names that have to fit, at a size of 1. 0 for one that does not count. */
  readonly first: number;
  readonly second: number;
}

/** All of these have to hold. */
interface Needs { readonly shapes: readonly Need[]; readonly nameOfA: readonly Need[]; readonly nameOfB: readonly Need[]; readonly names: readonly Need[] }

/**
 * What it takes for two items not to touch, `a` beginning no later than `b`: as they are, with the name of
 * one of them, and with both.
 * A name starts at its shape and runs to the right, but never past the dot, so close to now it
 * gets pushed left. Later on there is only more room, so an answer from an older `now` stays safe.
 */
function needs(a: Request, b: Request, dot: Moment): Needs {
  if (a.hair !== undefined) return needsHanging(a, b, dot);
  const left = LEFT + b.before;
  const right = RIGHT + a.after;
  return {
    shapes: [{ gap: diffSeconds(b.from, a.to), pad: left + right, first: 0, second: 0 }],
    nameOfA: [{ gap: diffSeconds(b.from, a.nameFrom), pad: RIGHT + left, first: a.nameWidth, second: 0 }],
    nameOfB: [{ gap: diffSeconds(dot, a.to), pad: GAP_PX + right, first: 0, second: b.nameWidth }],
    names: [{ gap: diffSeconds(dot, a.nameFrom), pad: GAP_PX + RIGHT, first: a.nameWidth, second: b.nameWidth }],
  };
}

/** For names that hang centered on a hair, which is all there is of their shape. Hairs may be as near to each other as they like. */
function needsHanging(a: Request, b: Request, dot: Moment): Needs {
  const gap = diffSeconds(b.from, a.from);
  const left = diffSeconds(dot, a.from);
  return {
    shapes: [],
    nameOfA: [{ gap, pad: HAIR_PAD_PX, first: a.nameWidth / 2, second: 0 }],
    nameOfB: [{ gap, pad: HAIR_PAD_PX, first: 0, second: b.nameWidth / 2 }, { gap: left, pad: HAIR_PAD_PX - DOT_PX, first: 0, second: b.nameWidth }],
    names: [{ gap, pad: HANG_GAP_PX, first: a.nameWidth / 2, second: b.nameWidth / 2 }, { gap: left, pad: HANG_GAP_PX - DOT_PX, first: a.nameWidth / 2, second: b.nameWidth }],
  };
}

type Size = (zoom: number) => number;
const NO_NAME: Size = () => 0;

/** Two zooms that are the same can differ in their last digit, and leave no sliver between them. */
const SAME = 1 - 1e-9;
/** Each round comes closer from the safe side, so a few are enough. */
const ROUNDS = 5;
/** The furthest zoom at which they stand apart. 0 when they overlap in time. Only what is inside `during` matters, and past its ends any answer there will do. */
function apartFrom(all: readonly Need[], first: Size, second: Size, during: Window, least: number): number {
  let zoom = Infinity;
  for (const { gap, pad, first: a, second: b } of all) {
    if (gap <= 0) return 0;
    let one = gap / (pad + LARGEST * (a + b));
    if (a + b > 0 && one < during.widest) {
      // Two that just fit at the far end do, though the rounds below would stop a hair before it.
      const { widest } = during;
      if (gap / widest >= (pad + a * first(widest) + b * second(widest)) * SAME) continue;
      const furthest = gap / (pad + least * (a + b));
      if (furthest <= during.closest) one = furthest;
      else for (let i = 0; i < ROUNDS; i++) one = gap / (pad + a * first(one) + b * second(one));
    }
    zoom = Math.min(zoom, one);
  }
  return zoom;
}

/** Something in a lane that a name there has to keep clear of. */
export interface Near {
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
function nameGaps({ closest, widest }: Window, near: readonly Near[], sizes: Sizes): Window[] {
  const free: Window[] = [];
  const smallest: Size = () => sizes.least;
  let from = widest;
  // The one that comes in furthest out first: what is there already decides where the name can begin, and what comes in later whether it can stay.
  for (const one of near.toSorted((a, b) => b.during.widest - a.during.widest)) {
    const { during, needs: all, isFirst, other } = one;
    if (from <= closest || during.widest <= closest) break;
    if (during.closest >= from) continue;
    if (during.widest < from * SAME) {
      if (!touches(one, during.widest, fittedAt(during.widest, from, sizes))) continue;
      free.push({ closest: during.widest, widest: from });
      from = during.widest;
    }
    const apart = apartFrom(all, isFirst ? smallest : other, isFirst ? other : smallest, { closest: during.closest, widest: from }, sizes.least);
    if (apart < from * SAME) from = Math.max(apart, during.closest);
  }
  if (closest < from) free.push({ closest, widest: from });
  return free.filter(({ closest: c, widest: w }) => w >= c * LEAST_WINDOW);
}

const largest = (windows: Window[]) =>
  windows.reduce<Window | null>((best, w) => (best && size(best) >= size(w) ? best : w), null);

/**
 * The items in one lane, sorted so that only neighbors are looked at. Items that leave at about the
 * same zoom all show together just before it, so among them none overlap, and one order fits both ends.
 */
export class Lane {
  /** By how far out they come in. */
  private readonly tiers = new Map<number, Placed[]>();

  constructor(private readonly dot: Moment) {}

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
    const shape: Window[] = [];
    const name: Near[] = [];
    const block = (from: number, during: Window) => {
      if (from < during.widest * SAME) shape.push({ closest: Math.max(from, during.closest), widest: during.widest });
    };
    const keepClear = (during: Window, all: readonly Need[], isFirst: boolean, other: Size) => {
      if (all.some(({ gap, pad, first, second }) => gap < during.widest * (pad + LARGEST * (first + second)))) name.push({ during, needs: all, isFirst, other });
    };
    for (const [key, tier] of this.tiers) {
      const reach = FAR_REACH * LARGEST * 2 ** (key + 1);
      for (let i = firstIndex(tier, ({ request: r }) => diffSeconds(r.to, request.from) >= -reach); i < tier.length; i++) {
        const other = tier[i];
        if (diffSeconds(other.request.from, request.to) > reach) break;
        if (other === skip) continue;
        const isSecond = later(request, other.request);
        const [a, b] = isSecond ? [other.request, request] : [request, other.request];
        // Most are far apart, even if both were as large as can be.
        if (diffSeconds(b.from, a.to) >= other.shape.widest * (LEFT + RIGHT + GAP_PX + b.before + a.after + LARGEST * (a.nameWidth + b.nameWidth))) continue;
        const { shapes, nameOfA, nameOfB, names } = needs(a, b, this.dot);
        const [mine, its] = isSecond ? [nameOfB, nameOfA] : [nameOfA, nameOfB];
        block(apartFrom(shapes, NO_NAME, NO_NAME, other.shape, 0), other.shape);
        keepClear(other.shape, [...shapes, ...mine], !isSecond, NO_NAME);
        if (!other.name) continue;
        const { name: { widest }, request: { sizes } } = other;
        const size: Size = (zoom) => fittedAt(zoom, widest, sizes);
        block(apartFrom([...shapes, ...its], size, size, other.name, sizes.least), other.name);
        keepClear(other.name, [...shapes, ...nameOfA, ...nameOfB, ...names], !isSecond, size);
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
  { needName, scaleIn = (scale) => scale, dot }: {
    /** Leave out an item whenever its name does not fit. */
    needName: boolean;
    /** The zooms at which an item may take a lane, when that is not the same in all of them. */
    scaleIn?: (scale: Window, lane: number) => Window;
    dot: Moment;
  },
  lanes: Lane[],
): (Placed | null)[] {
  return requests.map((request): Placed | null => {
    let best: Placed | null = null;
    let bestScore = 0;
    for (let lane = 0; lane < request.lanes; lane++) {
      const blocks = (lanes[lane] ??= new Lane(dot)).blocks(request);
      for (const free of gaps(within(scaleIn(request.scale, lane), request.limits), blocks.shape)) {
        // Lower lanes win ties, so a sparse life stays close to the line. What a lane adds must not break them.
        const inScale = (w: Window) => size(within(w, request.scale));
        // Not even with its name all the way through it.
        if (3 * inScale(free) <= bestScore + 1e-9) continue;
        const name = largest(nameGaps(free, blocks.name, request.sizes));
        const shape = needName ? name : free;
        if (!shape || shape.widest < request.comesBy) continue;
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
 * Names that hang from the line, each at one of `depths`. The hair of a deeper one passes between the names over it, so it takes a
 * place there too, at the zooms at which it is drawn.
 */
export class Hooks {
  private readonly lanes: readonly Lane[];
  private readonly hairs = new Map<Placed, Placed>();

  constructor(depths: number, dot: Moment) {
    this.lanes = Array.from({ length: depths }, () => new Lane(dot));
  }

  /** Where there is most room for it beside those that hang already, and what else is near at each depth, or null. */
  hang(request: Request, near: (lane: number) => readonly Near[] = () => []): Placed | null {
    const thread = { ...request, nameWidth: 0 };
    const { hair: until = 0, takes = 1 } = request;
    let best: (Placed & { shape: Window }) | null = null;
    for (let lane = 0; lane + takes <= this.lanes.length; lane++) {
      const blocks = this.lanes.slice(lane, lane + takes).map((at) => at.blocks(request));
      const beside = [...blocks.flatMap(({ name }) => name), ...near(lane)];
      const passes = this.lanes.slice(0, lane).flatMap((over) => over.blocks(thread).shape)
        .flatMap(({ closest, widest }) => (widest > until ? [{ closest: Math.max(closest, until), widest }] : []));
      for (const free of gaps(within(request.scale, request.limits), [...blocks.flatMap(({ shape }) => shape), ...passes])) {
        const name = largest(nameGaps(free, beside, request.sizes));
        if (name && (!best || size(name) > size(best.shape) + 1e-9)) best = { request, lane, shape: { ...name }, name: { ...name } };
      }
    }
    if (best) this.put(best);
    return best;
  }

  private taken({ lane, request: { takes = 1 } }: Placed) {
    return this.lanes.slice(lane, lane + takes);
  }

  put(placed: Placed) {
    const { lane, shape, request } = placed;
    for (const at of this.taken(placed)) at.add(placed);
    const during = { closest: Math.max(shape.closest, request.hair ?? 0), widest: shape.widest };
    if (lane === 0 || during.closest >= during.widest) return;
    const hair = { ...placed, request: { ...request, nameWidth: 0 }, shape: during, name: null };
    this.hairs.set(placed, hair);
    for (const over of this.lanes.slice(0, lane)) over.add(hair);
  }

  take(placed: Placed) {
    for (const at of this.taken(placed)) at.remove(placed);
    const hair = this.hairs.get(placed);
    if (hair) for (const over of this.lanes.slice(0, placed.lane)) over.remove(hair);
    this.hairs.delete(placed);
  }
}

/**
 * Zoomed in past their scale, keeps items on for as long as their lane is free, the first ones
 * first, down to the zoom `until` gives. Run it before anything of lower rank gets a lane.
 */
export function stayWhenClose(places: readonly Placed[], lanes: readonly Lane[], until: (request: Request) => number = () => 0) {
  for (const placed of places) {
    const { shape, name } = placed;
    const least = Math.max(until(placed.request), placed.request.limits.closest);
    if (shape.closest <= least) continue;
    const lane = lanes[placed.lane];
    const blocks = lane.blocks(placed.request, placed);
    shape.closest = blocks.shape.reduce((edge, b) => (b.closest < shape.closest ? Math.max(edge, Math.min(b.widest, shape.closest)) : edge), least);
    if (!name) continue;
    const [first] = nameGaps({ closest: shape.closest, widest: name.widest }, blocks.name, placed.request.sizes);
    if (first?.widest === name.widest) name.closest = Math.min(name.closest, first.closest);
  }
}

/**
 * For a single lane, where two that touch at one zoom would both be too faint to read around it. The one that can be read stays until
 * the next has grown large enough to be, and then one goes exactly as the other comes.
 */
export function handOver(places: readonly Placed[], dot: Moment) {
  const edge = Math.sqrt(HAND_ZOOM);
  for (const placed of places.toSorted((a, b) => b.shape.closest - a.shape.closest)) {
    const { shape, name, request } = placed;
    if (!name || name.closest > shape.closest / SAME || shape.closest <= request.limits.closest / SAME) continue;
    const meets = (other: Placed) => {
      const alone = new Lane(dot);
      alone.add(other);
      const { shape: blocked, name: near } = alone.blocks(request);
      return blocked.length > 0 || near.some((one) => touches(one, one.during.widest, fittedAt(one.during.widest, name.widest, request.sizes)));
    };
    const next = places.filter((other) => other !== placed && other.takes === undefined && other.shape.widest <= shape.closest / SAME && other.shape.widest > shape.closest / (2 * GROWN_ZOOM) && meets(other));
    const readable = Math.max(0, ...next.map((other) => (other.name ? other.name.widest / GROWN_ZOOM : 0)));
    // The rest of what comes meanwhile waits for it too, if it is still there by then.
    const waiting = next.filter((other) => other.shape.widest > readable / edge);
    if (readable / edge < request.limits.closest || waiting.length === 0 || waiting.some((other) => other.shape.closest > readable / GROWN_ZOOM)) continue;
    placed.gives = readable;
    shape.closest = name.closest = readable / edge;
    for (const other of waiting) other.takes = readable;
  }
}

/** The same the other way: zoomed out, a shape outlasts its name for as long as its lane is free, out to `widest`. */
export function stayWhenFar(places: readonly Placed[], lanes: readonly Lane[], widest: number) {
  for (const placed of places) {
    const { shape, request: { limits } } = placed;
    const lane = lanes[placed.lane];
    // A lane keeps its items by where they end, so this one leaves it and comes back.
    lane.remove(placed);
    shape.widest = lane.blocks(placed.request).shape.reduce(
      (edge, b) => (b.widest > shape.widest ? Math.min(edge, Math.max(b.closest, shape.widest)) : edge), Math.min(widest, limits.widest));
    lane.add(placed);
  }
}
