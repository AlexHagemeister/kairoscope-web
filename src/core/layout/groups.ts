// Gathers what does not fit into groups, so nothing of a person's own disappears.
//
// Neighbors join in a fixed order, closest pair first, which makes a tree. At any zoom the groups are
// the branches whose centers stand at least GROUP_SPACING_PX apart. The tree is built once from the
// dates, so travel never changes a group, and zooming only joins or parts two at a time.

import { FADE_ZOOM, GROUP_SPACING_PX } from "./tuning";

interface Node {
  /** The members, as a range in time order: first <= i < end. */
  readonly first: number;
  readonly end: number;
  /** The mean time of the members. */
  readonly center: number;
  /** The two parts, and the zoom at which they join. */
  readonly parts: readonly [Node, Node] | null;
  readonly joins: number;
}

export type Tree = Node | null;

/** `times` in order, earliest first. */
export function buildTree(times: readonly number[]): Tree {
  const n = times.length;
  if (n === 0) return null;
  const nodes: (Node | null)[] = times.map((center, i) => ({ first: i, end: i + 1, center, parts: null, joins: 0 }));
  const next = times.map((_, i) => i + 1);
  const previous = times.map((_, i) => i - 1);
  const version = new Uint32Array(n);

  // A heap of neighboring pairs, closest first. A pair is stale once either side has changed.
  type Pair = { gap: number; left: number; right: number; stamp: number };
  const heap: Pair[] = [];
  const before = (a: Pair, b: Pair) => a.gap < b.gap || (a.gap === b.gap && a.left < b.left);
  const push = (left: number, right: number) => {
    const pair = { gap: nodes[right]!.center - nodes[left]!.center, left, right, stamp: version[left] + version[right] };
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

  for (let i = 0; i + 1 < n; i++) push(i, i + 1);
  while (heap.length > 0) {
    const { gap, left, right, stamp } = pop();
    const a = nodes[left];
    const b = nodes[right];
    if (!a || !b || stamp !== version[left] + version[right]) continue;
    const size = b.end - a.first;
    nodes[left] = {
      first: a.first,
      end: b.end,
      center: a.center + (gap * (b.end - b.first)) / size,
      parts: [a, b],
      joins: gap / GROUP_SPACING_PX,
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

export interface Gathering {
  first: number;
  end: number;
  /** In seconds, like the times the tree was built from. */
  center: number;
  opacity: number;
}

/**
 * The groups between two times. `weight(first, end)` says how much of that range is hidden, from 0
 * for none to its full count. Two groups about to join slide together, and the lighter one fades out,
 * so at the moment they join there is nothing to see.
 */
export function gather(
  tree: Tree,
  zoom: number,
  from: number,
  to: number,
  times: readonly number[],
  weight: (first: number, end: number) => number,
): Gathering[] {
  const found: Gathering[] = [];
  if (!tree) return found;
  const slack = 2 * GROUP_SPACING_PX * FADE_ZOOM * zoom;
  // A loop and not recursion: a tree of evenly spaced days can be thousands deep.
  const stack = [{ node: tree, center: tree.center, opacity: 1 }];
  while (stack.length > 0) {
    const { node, center, opacity } = stack.pop()!;
    if (times[node.end - 1] < from - slack || times[node.first] > to + slack) continue;
    const hidden = weight(node.first, node.end);
    if (hidden < 1e-6) continue;
    if (!node.parts || node.joins <= zoom) {
      found.push({ first: node.first, end: node.end, center, opacity: opacity * Math.min(1, hidden) });
      continue;
    }
    const joined = 1 - Math.min(1, Math.log(node.joins / zoom) / Math.log(FADE_ZOOM));
    const [a, b] = node.parts;
    const lead = weight(a.first, a.end) - weight(b.first, b.end);
    const share = Math.min(1, Math.max(0, 0.5 + lead / 2));
    for (const [part, keeps] of [[b, 1 - share], [a, share]] as const) {
      stack.push({
        node: part,
        center: part.center + (center - part.center) * joined,
        opacity: opacity * (1 - joined * (1 - keeps)),
      });
    }
  }
  return found;
}
