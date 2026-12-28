// Carries a prepared layout from one thread to another. As it is, one of 5,000 entries is some
// 200,000 small objects, and taking them in would hold up the screen it was meant to spare. Packed,
// it is a few arrays of numbers. The shapes are left out, and worked out again as each one shows.

import type { Moment, Zones } from "../time";
import type { Tree } from "./groups";
import type { Entry, Item, Prepared, Rows } from "./prepare";
import type { Window } from "./lanes";
import { profileOf, type Profile } from "./profile";

/** A person's own only. History is short enough to prepare where it is drawn. */
export interface Packed {
  readonly epoch: Moment;
  readonly rows: Rows;
  readonly digitWidth: number;
  /** ENTRY numbers for each entry. */
  readonly entries: Float64Array<ArrayBuffer>;
  /** The names that were cut short, by the entry's index. */
  readonly cut: ReadonlyMap<number, string>;
  /** NODE numbers for each branch of the tree of groups, parts before the whole. */
  readonly tree: Float64Array<ArrayBuffer>;
}

const ENTRY = 13; // item, from, to, anchor, what rounding lost from those three, name width, lane, shape's closest and widest, name's closest and widest
const NODE = 7; // first, end, center and what rounding lost from it, joins, and the indexes of its two parts
const NONE = -1;

type Node = NonNullable<Tree>;

export function pack({ epoch, rows, digitWidth, own, tree }: Prepared, items: readonly Item[]): Packed {
  const indexOf = new Map(items.map((item, i) => [item, i]));
  const entries = new Float64Array(own.length * ENTRY);
  const cut = new Map<number, string>();
  own.forEach(({ item, from, to, anchor, rest, nameWidth, text, place }, i) => {
    const { shape, name } = place ?? { shape: null, name: null };
    entries.set([
      indexOf.get(item)!, from, to, anchor, rest.from, rest.to, rest.anchor, nameWidth, place?.lane ?? NONE,
      shape?.closest ?? NONE, shape?.widest ?? NONE, name?.closest ?? NONE, name?.widest ?? NONE,
    ], i * ENTRY);
    if (text !== item.name) cut.set(i, text);
  });
  return { epoch, rows, digitWidth, entries, cut, tree: packTree(tree, own.length) };
}

/** `items` are the ones it was prepared from, in the same order, and so are `zones`. */
export function unpack({ epoch, rows, digitWidth, entries, cut, tree }: Packed, items: readonly Item[], zones: Zones): Prepared {
  const window = (at: number): Window | null =>
    entries[at] === NONE ? null : { closest: entries[at], widest: entries[at + 1] };
  const own = Array.from({ length: entries.length / ENTRY }, (_, i): Entry => {
    const at = i * ENTRY;
    const item = items[entries[at]];
    const shape = window(at + 9);
    let profile: Profile | null = null;
    return {
      item,
      get profile() {
        return (profile ??= profileOf(item.timing, zones));
      },
      from: entries[at + 1],
      to: entries[at + 2],
      anchor: entries[at + 3],
      rest: { from: entries[at + 4], to: entries[at + 5], anchor: entries[at + 6] },
      nameWidth: entries[at + 7],
      text: cut.get(i) ?? item.name,
      place: shape && { lane: entries[at + 8], shape, name: window(at + 11) },
    };
  });
  return { epoch, rows, digitWidth, own, ownTimes: own.map(({ anchor, rest }) => ({ seconds: anchor, rest: rest.anchor })), tree: unpackTree(tree), history: [] };
}

// Loops and not recursion: a tree of evenly spaced days can be thousands deep.

function packTree(tree: Tree, leaves: number): Float64Array<ArrayBuffer> {
  if (!tree) return new Float64Array(0);
  const order: Node[] = [tree];
  for (let i = 0; i < order.length; i++) if (order[i].parts) order.push(...order[i].parts!);
  order.reverse();
  const indexOf = new Map(order.map((node, i) => [node, i]));
  const packed = new Float64Array((2 * leaves - 1) * NODE);
  order.forEach(({ first, end, center, joins, parts }, i) => {
    packed.set([first, end, center.seconds, center.rest, joins, ...(parts ? parts.map((part) => indexOf.get(part)!) : [NONE, NONE])], i * NODE);
  });
  return packed;
}

function unpackTree(packed: Float64Array): Tree {
  const nodes: Node[] = [];
  for (let at = 0; at < packed.length; at += NODE) {
    const left = packed[at + 5];
    nodes.push({
      first: packed[at], end: packed[at + 1], center: { seconds: packed[at + 2], rest: packed[at + 3] }, joins: packed[at + 4],
      parts: left === NONE ? null : [nodes[left], nodes[packed[at + 6]]],
    });
  }
  return nodes.at(-1) ?? null;
}
