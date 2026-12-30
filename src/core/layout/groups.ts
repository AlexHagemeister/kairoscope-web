// Gathers what does not fit into groups, so nothing of a person's own disappears.
//
// Neighbors join in a fixed order, closest pair first, which makes a tree. At any zoom the groups are
// the branches whose centers stand at least GROUP_SPACING_PX apart. The tree is built once from the
// dates, so travel never changes a group, and zooming only joins or parts two at a time.
// Photos gather by the same tree, into stacks (pictures.ts).

import { add, diffSeconds, type Moment } from "../time";
import { fittedAt, slowestFor, swelling } from "./size";
import { FADE_ZOOM, GROUP_SPACING_PX, LARGEST_NUMBER, LIFE_GATHERS } from "./tuning";

export interface Node {
  /** The members, as a range in time order: first <= i < end. */
  readonly first: number;
  readonly end: number;
  /** The mean time of the members. */
  readonly center: Moment;
  /** The two parts, and the zoom at which they join. */
  readonly parts: readonly [Node, Node] | null;
  readonly joins: number;
}

export type Tree = Node | null;

/** Less than this is rounding, and not an entry. */
const NOTHING = 1e-6;
/** Far enough past the screen that whatever a group on it may join is looked at too. */
const SLACK_PX = 10 * GROUP_SPACING_PX;

/**
 * What there is to gather, in the order of their anchors, earliest first. One with a `closest` is there
 * only from that zoom outward, and closer in it draws nothing toward itself.
 */
type Members = readonly { readonly anchor: Moment; readonly closest?: number }[];

/** Two join once their centers are `spacing` px apart. */
export function buildTree(members: Members, spacing: number): Tree {
  const n = members.length;
  if (n === 0) return null;
  /** By their first member. Null for one that another node has taken in, or that is not there yet. */
  const nodes: (Node | null)[] = members.map(() => null);
  const next = members.map(() => n);
  const previous = members.map(() => -1);
  const version = new Uint32Array(n);
  const closestOf = (i: number) => members[i].closest ?? 0;
  const coming = members.map((_, i) => i).sort((a, b) => closestOf(a) - closestOf(b) || a - b);
  let arrived = 0;

  // A heap of neighboring pairs, closest first. A pair is stale once either side has changed, or something stands between.
  type Pair = { gap: number; left: number; right: number; stamp: number };
  const heap: Pair[] = [];
  const before = (a: Pair, b: Pair) => a.gap < b.gap || (a.gap === b.gap && a.left < b.left);
  const push = (left: number, right: number) => {
    const pair = { gap: diffSeconds(nodes[right]!.center, nodes[left]!.center), left, right, stamp: version[left] + version[right] };
    let i = heap.push(pair) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!before(pair, heap[up])) break;
      heap[i] = heap[up];
      i = up;
    }
    heap[i] = pair;
  };
  const pop = (): Pair => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && before(heap[child + 1], heap[child])) child++;
        if (!before(heap[child], last)) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = last;
    }
    return top;
  };

  function arrive(i: number) {
    let left = i - 1;
    while (left >= 0 && !nodes[left]) left--;
    // It stands among what has joined already, and is one of them.
    if (left >= 0 && nodes[left]!.end > i) return;
    let right = left >= 0 ? next[left] : i + 1;
    while (right < n && !nodes[right]) right++;
    nodes[i] = { first: i, end: i + 1, center: members[i].anchor, parts: null, joins: 0 };
    previous[i] = left;
    next[i] = right;
    if (left >= 0) {
      next[left] = i;
      push(left, i);
    }
    if (right < n) {
      previous[right] = i;
      push(i, right);
    }
  }

  let zoom = 0;
  while (heap.length > 0 || arrived < n) {
    if (arrived < n && (heap.length === 0 || closestOf(coming[arrived]) <= heap[0].gap / spacing)) {
      zoom = Math.max(zoom, closestOf(coming[arrived]));
      arrive(coming[arrived++]);
      continue;
    }
    const { gap, left, right, stamp } = pop();
    const a = nodes[left];
    const b = nodes[right];
    if (!a || !b || next[left] !== right || stamp !== version[left] + version[right]) continue;
    const size = b.end - a.first;
    nodes[left] = {
      first: a.first,
      end: b.end,
      center: add(a.center, (gap * (b.end - b.first)) / size),
      parts: [a, b],
      joins: (zoom = Math.max(zoom, gap / spacing)),
    };
    nodes[right] = null;
    // Stamps only grow, and the merged slot takes both, so no old pair can match again.
    version[left] += version[right] + 1;
    next[left] = next[right];
    if (next[left] < n) {
      previous[next[left]] = left;
      push(left, next[left]);
    }
    if (previous[left] >= 0) push(previous[left], left);
  }
  return nodes[0];
}

export type Range = readonly [first: number, end: number];

export interface Gathering {
  /** The members it speaks for, as ranges. Each member is in one group. */
  ranges: Range[];
  /** Members to show the number of while it speaks for none: the ones it is handing over or taking on. */
  passing: Range[];
  center: Moment;
  opacity: number;
  /** It grows from where it parts from its neighbor. The one that never did is always the largest. */
  size: number;
}

/** The larger part of every branch carries its name on. A smaller part starts a line that ends in the larger's. */
interface Line {
  readonly into: Line | null;
  /** 0 to 1: how much of this line's weight the other one has taken over. */
  readonly given: number;
  /** The zoom at which it parts from that one. */
  readonly from: number;
  leaf: Gathering | null;
  weight: number;
}

/** Of the zooming it takes two groups to join: first the smaller one fades out, then the larger one slides. */
const FADE_SHARE = 0.4;

/**
 * The groups within `reach` seconds of `middle`. `weight(first, end)` says how much of that range is hidden, from 0
 * for none to its full count. When two groups are about to join, the smaller number fades out where
 * it stands and the larger one takes over its members, then slides to where the joined one will be.
 * So two numbers never run into each other, and there is always one that can be read.
 */
export function gather(
  tree: Tree,
  zoom: number,
  middle: Moment,
  reach: number,
  members: Members,
  weight: (first: number, end: number) => number,
): Gathering[] {
  if (!tree) return [];
  const far = reach + SLACK_PX * zoom;
  // The one that parts from nothing is as large as numbers get once there are two, and shrinks as a whole life draws away.
  // A life that is all in one week is no smaller for it.
  const lines: Line[] = [{ into: null, given: 0, from: Math.max(tree.joins, LIFE_GATHERS) * Math.exp(slowestFor(LARGEST_NUMBER)), leaf: null, weight: 0 }];
  // It swells as it fades in, and is there by the time the larger one slides.
  const sizeOf = ({ from, given }: Line) => fittedAt(zoom, from, LARGEST_NUMBER, slowestFor(LARGEST_NUMBER)) * swelling(1 - given);
  // A loop and not recursion: a tree of evenly spaced days can be thousands deep.
  const stack = [{ node: tree, center: tree.center, opacity: 1, line: lines[0] }];
  while (stack.length > 0) {
    const { node, center, opacity, line } = stack.pop()!;
    if (diffSeconds(members[node.end - 1].anchor, middle) < -far || diffSeconds(members[node.first].anchor, middle) > far) continue;
    if (!node.parts || node.joins <= zoom) {
      line.weight = weight(node.first, node.end);
      line.leaf = { ranges: [[node.first, node.end]], passing: [], center, opacity, size: sizeOf(line) };
      continue;
    }
    // Nothing hidden in either part, so there is nothing to say about it.
    if (weight(node.first, node.end) < NOTHING && !lines.some((l) => l.into === line)) continue;
    const joined = 1 - Math.min(1, Math.log(node.joins / zoom) / Math.log(FADE_ZOOM));
    const given = Math.min(1, joined / FADE_SHARE);
    const slid = Math.max(0, (joined - FADE_SHARE) / (1 - FADE_SHARE));
    const at = (part: Node) => add(part.center, diffSeconds(center, part.center) * slid);
    const [a, b] = node.parts;
    const [large, small] = b.end - b.first > a.end - a.first ? [b, a] : [a, b];
    stack.push({ node: large, center: at(large), opacity, line });
    if (weight(small.first, small.end) < NOTHING) continue;
    const joining: Line = { into: line, given, from: node.joins, leaf: null, weight: 0 };
    lines.push(joining);
    stack.push({ node: small, center: at(small), opacity: opacity * (1 - given), line: joining });
  }

  // Later lines end in earlier ones, so going backwards settles each before it is passed on.
  for (let i = lines.length - 1; i > 0; i--) {
    const { into, given, leaf, weight: own } = lines[i];
    if (!leaf || !into?.leaf) continue;
    into.weight += Math.min(1, own) * given;
    if (given >= 0.5) {
      into.leaf.ranges.push(...leaf.ranges);
      leaf.passing = leaf.ranges;
      leaf.ranges = [];
    } else if (given > 0) {
      into.leaf.passing.push(...leaf.ranges);
    }
  }
  return lines.flatMap(({ leaf, weight: total }) =>
    leaf && total >= NOTHING ? [{ ...leaf, opacity: leaf.opacity * Math.min(1, total) }] : []);
}
