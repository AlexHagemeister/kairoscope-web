// Photos gather into stacks (pictures.ts). Neighbors join in a fixed order, closest pair first, which makes a tree. At any zoom
// the stacks are the branches whose centers stand far enough apart. The tree is built once from the dates, so travel never
// changes a stack, and zooming only joins or parts two at a time.

import { add, diffSeconds, type Moment } from "../time";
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
