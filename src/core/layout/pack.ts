// Carries a prepared layout from one thread to another. As it is, one of 5,000 entries is some
// 200,000 small objects, and taking them in would hold up the screen it was meant to spare. Packed,
// it is a few arrays of numbers. The shapes are left out, and worked out again as each one shows.

import type { Moment, Zones } from "../time";
import type { Node, Tree } from "./groups";
import { inOrder, momentOf, type Picture, type PlacedPicture } from "./pictures";
import { canBeCounted, type Entry, type Item, type Prepared, type Rows } from "./prepare";
import type { Window } from "./lanes";
import { profileOf, type Profile } from "./profile";

/** A person's own only. History is short enough to prepare where it is drawn. */
export interface Packed {
  readonly rows: Rows;
  readonly digitWidth: number;
  /** ENTRY numbers for each entry. */
  readonly entries: Float64Array<ArrayBuffer>;
  /** The names that were cut short, by the entry's index. */
  readonly cut: ReadonlyMap<number, string>;
  /** NODE numbers for each branch of the tree of groups, parts before the whole. */
  readonly tree: Float64Array<ArrayBuffer>;
  /** PICTURE numbers for each photo that has a place, and how those gather. */
  readonly pictures: { readonly placed: Float64Array<ArrayBuffer>; readonly tree: Float64Array<ArrayBuffer> } | null;
}

const ENTRY = 15; // item, from, to, and anchor in days and seconds, length, name width, lane, shape's closest and widest, name's closest and widest, pictured
const PICTURE = 8; // photo, anchor in days and seconds, closest, first and last in days and seconds
const NODE = 7; // first, end, center in days and seconds, joins, and the indexes of its two parts
const NONE = -1;

export function pack({ rows, digitWidth, own, tree, pictures }: Prepared, items: readonly Item[], photos: readonly Picture[] = []): Packed {
  const indexOf = new Map(items.map((item, i) => [item, i]));
  const entries = new Float64Array(own.length * ENTRY);
  const cut = new Map<number, string>();
  own.forEach(({ item, from, to, anchor, length, nameWidth, text, place, pictured }, i) => {
    const { shape, name } = place ?? { shape: null, name: null };
    entries.set([
      indexOf.get(item)!, from.day, from.sec, to.day, to.sec, anchor.day, anchor.sec, length, nameWidth, place?.lane ?? NONE,
      shape?.closest ?? NONE, shape?.widest ?? NONE, name?.closest ?? NONE, name?.widest ?? NONE, pictured ?? NONE,
    ], i * ENTRY);
    if (text !== item.name) cut.set(i, text);
  });
  return { rows, digitWidth, entries, cut, tree: packTree(tree), pictures: pictures && { placed: packPlaced(pictures.placed, photos), tree: packTree(pictures.tree) } };
}

function packPlaced(placed: readonly PlacedPicture[], photos: readonly Picture[]): Float64Array<ArrayBuffer> {
  const indexOf = new Map(photos.map((picture, i) => [picture, i]));
  return Float64Array.from(placed.flatMap(({ picture, anchor, closest, first, last }) =>
    [indexOf.get(picture)!, anchor.day, anchor.sec, closest, first.day, first.sec, last.day, last.sec]));
}

/** Everything whose buffers can move to the other thread, instead of being copied. */
export const buffersOf = ({ entries, tree, pictures }: Packed): ArrayBuffer[] =>
  [entries, tree, ...(pictures ? [pictures.placed, pictures.tree] : [])].map(({ buffer }) => buffer);

/** `items` and `photos` are the ones it was prepared from, in the same order, and `zones` the same. */
export function unpack({ rows, digitWidth, entries, cut, tree, pictures }: Packed, items: readonly Item[], zones: Zones, photos: readonly Picture[] = []): Prepared {
  const window = (at: number): Window | null =>
    entries[at] === NONE ? null : { closest: entries[at], widest: entries[at + 1] };
  const moment = (at: number): Moment => ({ day: entries[at], sec: entries[at + 1] });
  const own = Array.from({ length: entries.length / ENTRY }, (_, i): Entry => {
    const at = i * ENTRY;
    const item = items[entries[at]];
    const shape = window(at + 10);
    let profile: Profile | null = null;
    return {
      item,
      get profile() {
        return (profile ??= profileOf(item.timing, zones));
      },
      from: moment(at + 1),
      to: moment(at + 3),
      anchor: moment(at + 5),
      length: entries[at + 7],
      nameWidth: entries[at + 8],
      text: cut.get(i) ?? item.name,
      pictured: entries[at + 14] === NONE ? null : entries[at + 14],
      place: shape && { lane: entries[at + 9], shape, name: window(at + 12) },
    };
  });
  return { rows, digitWidth, own, counted: own.filter(canBeCounted), tree: unpackTree(tree), history: [], pictures: pictures && unpackPictures(pictures, own, photos) };
}

function unpackPictures({ placed, tree }: NonNullable<Packed["pictures"]>, own: readonly Entry[], photos: readonly Picture[]) {
  const moments = new Map(own.filter(({ pictured }) => pictured !== null).map((entry) => [entry.item.id, momentOf(entry)]));
  return inOrder(Array.from({ length: placed.length / PICTURE }, (_, i): PlacedPicture => {
    const [photo, day, sec, closest, firstDay, firstSec, lastDay, lastSec] = placed.subarray(i * PICTURE);
    return { picture: photos[photo], anchor: { day, sec }, closest, first: { day: firstDay, sec: firstSec }, last: { day: lastDay, sec: lastSec }, moment: moments.get(photos[photo].entryId) ?? null };
  }), unpackTree(tree));
}

// Loops and not recursion: a tree of evenly spaced days can be thousands deep.

function packTree(tree: Tree): Float64Array<ArrayBuffer> {
  if (!tree) return new Float64Array(0);
  const order: Node[] = [tree];
  for (let i = 0; i < order.length; i++) if (order[i].parts) order.push(...order[i].parts!);
  order.reverse();
  const indexOf = new Map(order.map((node, i) => [node, i]));
  const packed = new Float64Array(order.length * NODE);
  order.forEach(({ first, end, center, joins, parts }, i) => {
    packed.set([first, end, center.day, center.sec, joins, ...(parts ? parts.map((part) => indexOf.get(part)!) : [NONE, NONE])], i * NODE);
  });
  return packed;
}

function unpackTree(packed: Float64Array): Tree {
  const nodes: Node[] = [];
  for (let at = 0; at < packed.length; at += NODE) {
    const left = packed[at + 5];
    nodes.push({
      first: packed[at], end: packed[at + 1], center: { day: packed[at + 2], sec: packed[at + 3] }, joins: packed[at + 4],
      parts: left === NONE ? null : [nodes[left], nodes[packed[at + 6]]],
    });
  }
  return nodes.at(-1) ?? null;
}
