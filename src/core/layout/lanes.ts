// Gives each item one lane, for good, and the zooms at which it shows there.
//
// Everything is worked out in time and zoom, never in what is on the screen. Two neighbors in a lane
// run into each other at one exact zoom, because the further out you are the more time a name
// covers. So each item has a window of zooms, and moving along the line changes nothing.
//
// Times are seconds from any one instant, and `dot` is now among them. Zoom is seconds per px, so larger is further out.

import { GAP_PX, LEAST_WINDOW, MAX_NAME_PX, MIN_SHAPE_PX } from "./tuning";

/** Shows when closest < zoom <= widest. */
export interface Window {
  closest: number;
  widest: number;
}

export interface Request {
  /** Where the shape begins and ends in time. */
  readonly from: number;
  readonly to: number;
  /** Px it reaches past those, for ends that fade out. */
  readonly before: number;
  readonly after: number;
  readonly nameWidth: number;
  /** Where the name starts: the first part of the shape that can be seen. */
  readonly nameFrom: number;
  /** What rounding lost from each of them, early in time. */
  readonly rest: { readonly from: number; readonly to: number; readonly nameFrom: number };
  /** The zooms at which it is in scale. */
  readonly scale: Window;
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

/**
 * The zoom past which two items touch, with or without their names. 0 when they overlap in time.
 * A name starts at its shape and runs to the right, but never past the dot, so close to now it
 * gets pushed left. Later on there is only more room, so an answer from an older `now` stays safe.
 */
export function touch(a: Request, aNamed: boolean, b: Request, bNamed: boolean, dot: number): number {
  if (later(a, b)) return touch(b, bNamed, a, aNamed, dot);
  const left = LEFT + b.before;
  const right = RIGHT + a.after;
  let zoom = (b.from - a.to + (b.rest.from - a.rest.to)) / (left + right);
  if (aNamed) zoom = Math.min(zoom, (b.from - a.nameFrom + (b.rest.from - a.rest.nameFrom)) / (a.nameWidth + RIGHT + left));
  if (bNamed) zoom = Math.min(zoom, (dot - a.to) / (b.nameWidth + GAP_PX + right));
  if (aNamed && bNamed) zoom = Math.min(zoom, (dot - a.nameFrom) / (a.nameWidth + b.nameWidth + GAP_PX + RIGHT));
  return Math.max(0, zoom);
}

/** Whether `a` begins after `b`. */
const later = (a: Request, b: Request) => a.from - b.from + (a.rest.from - b.rest.from) > 0;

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

const largest = (windows: Window[]) =>
  windows.reduce<Window | null>((best, w) => (best && size(best) >= size(w) ? best : w), null);

/**
 * The items in one lane, sorted so that only neighbors are looked at. Items that leave at about the
 * same zoom all show together just before it, so among them none overlap, and one order fits both ends.
 */
export class Lane {
  private readonly tiers = new Map<number, Placed[]>();

  constructor(private readonly dot: number) {}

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

  /** The zooms at which `request` would touch something here: its shape, and its name. */
  blocks(request: Request, skip?: Placed): { shape: Window[]; name: Window[] } {
    const shape: Window[] = [];
    const name: Window[] = [];
    const block = (list: Window[], from: number, during: Window) => {
      if (from < during.widest) list.push({ closest: Math.max(from, during.closest), widest: during.widest });
    };
    for (const [key, tier] of this.tiers) {
      const reach = FAR_REACH * 2 ** (key + 1);
      for (let i = firstIndex(tier, ({ request: r }) => r.to - request.from + (r.rest.to - request.rest.from) >= -reach); i < tier.length; i++) {
        const other = tier[i];
        if (other.request.from - request.to + (other.request.rest.from - request.rest.to) > reach) break;
        if (other === skip) continue;
        block(shape, touch(request, false, other.request, false, this.dot), other.shape);
        block(name, touch(request, true, other.request, false, this.dot), other.shape);
        if (!other.name) continue;
        block(shape, touch(request, false, other.request, true, this.dot), other.name);
        block(name, touch(request, true, other.request, true, this.dot), other.name);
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
  { needName, scaleIn = (scale) => scale, dot = 0 }: {
    /** Leave out an item whenever its name does not fit. */
    needName: boolean;
    /** The zooms at which an item may take a lane, when that is not the same in all of them. */
    scaleIn?: (scale: Window, lane: number) => Window;
    /** Now, in the requests' own seconds. */
    dot?: number;
  },
  lanes: Lane[],
): (Placed | null)[] {
  return requests.map((request): Placed | null => {
    let best: Placed | null = null;
    let bestScore = 0;
    for (let lane = 0; lane < request.lanes; lane++) {
      const blocks = (lanes[lane] ??= new Lane(dot)).blocks(request);
      for (const free of gaps(scaleIn(request.scale, lane), blocks.shape)) {
        const name = largest(gaps(free, blocks.name));
        const shape = needName ? name : free;
        if (!shape) continue;
        // Lower lanes win ties, so a sparse life stays close to the line. What a lane adds must not break them.
        const inScale = (w: Window) => size({ closest: Math.max(w.closest, request.scale.closest), widest: Math.min(w.widest, request.scale.widest) });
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
    const blocks = lanes[placed.lane].blocks(placed.request, placed);
    const downTo = (blocked: Window[], widest: number) =>
      blocked.reduce((edge, b) => (b.closest < widest ? Math.max(edge, Math.min(b.widest, widest)) : edge), least);
    shape.closest = downTo(blocks.shape, shape.closest);
    if (name) name.closest = Math.max(shape.closest, downTo(blocks.name, name.closest));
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
