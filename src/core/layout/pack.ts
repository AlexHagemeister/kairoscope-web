// Carries a prepared layout from one thread to another. As it is, one of 5,000 entries is some
// 200,000 small objects, and taking them in would hold up the screen it was meant to spare. Packed,
// it is a few arrays of numbers. The shapes are left out, and worked out again as each one shows.

import type { Moment, Zones } from "../time";
import type { Node, Tree } from "./groups";
import { inOrder, momentOf, type Picture, type PlacedPicture } from "./pictures";
import { heldBy, pointsOf } from "./points";
import { type Entry, type Item, type Prepared, type Rows } from "./prepare";
import type { Window } from "./lanes";
import { profileOf, type Profile } from "./profile";

/** A person's own only. History is short enough to prepare where it is drawn. */
export interface Packed {
  readonly rows: Rows;
  readonly gathers: number;
  readonly life: Prepared["life"];
  readonly digitWidth: number;
  /** ENTRY numbers for each entry. */
  readonly entries: Float64Array<ArrayBuffer>;
  /** The names that are not written as they were given, cut short or on two lines, by the entry's index. */
  readonly cut: ReadonlyMap<number, string>;
  /** The other entries that one speaks for, by its index, as indexes of the items. */
  readonly also: ReadonlyMap<number, readonly number[]>;
  /** PICTURE numbers for each photo that has a place, and how those gather. */
  readonly pictures: { readonly placed: Float64Array<ArrayBuffer>; readonly tree: Float64Array<ArrayBuffer> } | null;
}

const ENTRY = 18; // item, from, to, and anchor in days and seconds, length, width of its name and of the second line of that, lane, shape's closest and widest, name's closest and widest, pictured, where it gives its lane and takes it
const PICTURE = 8; // photo, anchor in days and seconds, closest, first and last in days and seconds
const NODE = 7; // first, end, center in days and seconds, joins, and the indexes of its two parts
const NONE = -1;

export function pack({ rows, gathers, life, digitWidth, own, pictures }: Prepared, items: readonly Item[], photos: readonly Picture[] = []): Packed {
  const indexOf = new Map(items.map((item, i) => [item, i]));
  const entries = new Float64Array(own.length * ENTRY);
  const cut = new Map<number, string>();
  const spoken = new Map<number, number[]>();
  own.forEach(({ item, from, to, anchor, length, widths: [width, second], text, place, also, pictured }, i) => {
    const { shape, name } = place ?? { shape: null, name: null };
    entries.set([
      indexOf.get(item)!, from.day, from.sec, to.day, to.sec, anchor.day, anchor.sec, length, width, second ?? NONE, place?.lane ?? NONE,
      shape?.closest ?? NONE, shape?.widest ?? NONE, name?.closest ?? NONE, name?.widest ?? NONE, pictured ?? NONE, place?.gives ?? NONE, place?.takes ?? NONE,
    ], i * ENTRY);
    if (text !== item.name) cut.set(i, text);
    if (also.length > 0) spoken.set(i, also.map((one) => indexOf.get(one)!));
  });
  return { rows, gathers, life, digitWidth, entries, cut, also: spoken, pictures: pictures && { placed: packPlaced(pictures.placed, photos), tree: packTree(pictures.tree) } };
}

function packPlaced(placed: readonly PlacedPicture[], photos: readonly Picture[]): Float64Array<ArrayBuffer> {
  const indexOf = new Map(photos.map((picture, i) => [picture, i]));
  return Float64Array.from(placed.flatMap(({ picture, anchor, closest, first, last }) =>
    [indexOf.get(picture)!, anchor.day, anchor.sec, closest, first.day, first.sec, last.day, last.sec]));
}

/** Everything whose buffers can move to the other thread, instead of being copied. */
export const buffersOf = ({ entries, pictures }: Packed): ArrayBuffer[] =>
  [entries, ...(pictures ? [pictures.placed, pictures.tree] : [])].map(({ buffer }) => buffer);

/** `items` and `photos` are the ones it was prepared from, in the same order, and `zones` the same. */
export function unpack({ rows, gathers, life, digitWidth, entries, cut, also, pictures }: Packed, items: readonly Item[], zones: Zones, photos: readonly Picture[] = []): Prepared {
  const window = (at: number): Window | null =>
    entries[at] === NONE ? null : { closest: entries[at], widest: entries[at + 1] };
  const moment = (at: number): Moment => ({ day: entries[at], sec: entries[at + 1] });
  const own = Array.from({ length: entries.length / ENTRY }, (_, i): Entry => {
    const at = i * ENTRY;
    const item = items[entries[at]];
    const shape = window(at + 11);
    const widths = entries[at + 9] === NONE ? [entries[at + 8]] : [entries[at + 8], entries[at + 9]];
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
      widths,
      nameWidth: Math.max(...widths),
      text: cut.get(i) ?? item.name,
      also: also.get(i)?.map((one) => items[one]) ?? [],
      pictured: entries[at + 15] === NONE ? null : entries[at + 15],
      place: shape && { lane: entries[at + 10], shape, name: window(at + 13), ...(entries[at + 16] !== NONE && { gives: entries[at + 16] }), ...(entries[at + 17] !== NONE && { takes: entries[at + 17] }) },
    };
  });
  const stacks = pictures && unpackPictures(pictures, own, photos);
  return { rows, gathers, life, digitWidth, own, points: pointsOf(own, stacks?.placed ?? []), held: heldBy(own, rows.own.length, gathers), history: [], pictures: stacks };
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
