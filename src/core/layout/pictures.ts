// Where a person's photos stand, and how they gather into stacks. index.ts says what the rules are for.
//
// A stack is a branch of the tree in groups.ts, and keeps one order: the photos of its larger
// part, then those of the smaller. So the one on top is still on top after any number of joinings.

import {
  add, compare, DAY_SECONDS, diffSeconds, earliest, sinceTheBeginning, unclippedExtent, YEAR_SECONDS,
  type GivenDate, type Moment, type View, type Zones,
} from "../time";
import { buildTree, type Node, type Range, type Tree } from "./groups";
import type { Near, Window } from "./lanes";
import type { Entry, Rows } from "./prepare";
import { alignTo, type Words, type Written } from "./words";
import { fittedAt, slowestFor, swelling, UNDER_PICTURES } from "./size";
import {
  EVENT_LEAVES_SCREENS, FADE_ZOOM, LEAST_LIFE_YEARS, LIFE_GATHERS, LOOSE_SECONDS, MIN_SHAPE_PX, NAME_INSET_PX, NAME_TO_PICTURE_PX, NAMED_AGAIN_PX, NARROWEST_PICTURE, PHONE_PX, PICTURE_GAP_PX, PICTURE_LEAVES_SCREENS,
  LETS_GO_PX, PICTURE_NAME_FADE_PX, PICTURE_NAME_GAP_PX, NAME_TALL_PX, RISES_TO, SHEETS, TRUE_PX, UNTRUE_PX, WIDEST_PICTURE,
} from "./tuning";

/** A photo of one of the person's entries. */
export interface Picture {
  readonly id: string;
  readonly entryId: string;
  /** When it was taken, if its file says. */
  readonly taken?: GivenDate;
  /** Where it goes among its entry's photos, lowest first. */
  readonly place: number;
  /** Its width over its height. */
  readonly ratio: number;
}

export interface PlacedPicture {
  readonly picture: Picture;
  readonly anchor: Moment;
  /** Shows only at zooms past this, in seconds a px. Closer in, where it stands would say more than is known. */
  readonly closest: number;
  /** It is from somewhere between these two, and `anchor` need not be in the middle. */
  readonly first: Moment;
  readonly last: Moment;
  /** The moment it stands for, with its name as drawn. Null for a photo of a span, which has its line in a lane. */
  readonly moment: Caption | null;
}

export interface Caption extends Words {
  /** Shows only at zooms past this, whatever its photos know: they are from one minute, and it is from sometime in there. */
  readonly closest: number;
}

export interface Pictures {
  /** In time order, and those at one time by their entry and their place in it. */
  readonly placed: readonly PlacedPicture[];
  readonly tree: Tree;
  /** Indexes of `placed`. Every branch of the tree is one run of these, the photo on top first. */
  readonly order: readonly number[];
  /** By their entries, which name goes first where two would meet: the one that stands apart from further out. So one that shows never gives way to one that comes later. */
  readonly ranks: ReadonlyMap<string, number>;
  /** By their entries, the zoom from which on some stack is all of that one: its name grows from there. */
  readonly apart: ReadonlyMap<string, number>;
}

/** One picture of a stack, as it is drawn. */
export interface Sheet {
  readonly picture: Picture;
  readonly width: number;
  /** How many lie on it, from 0 for the top one to SHEETS. In between while one slides under another. */
  readonly depth: number;
  readonly opacity: number;
}

export interface Stack {
  /** How many photos it holds. */
  readonly count: number;
  /** It holds nothing: it slides under a neighbor that counts its photos already, or they are only coming in. */
  readonly passing: boolean;
  /** The middle of the picture on top. */
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** The top one first. Never empty. More than SHEETS only while some fade. */
  readonly sheets: readonly Sheet[];
  /** The width of the picture that the others show from under: their own top one, or on the way under a neighbor, its. */
  readonly cover: number;
  /** How strongly to show the number: 0 for one photo alone. */
  readonly counted: number;
  /** 0 to 1: how true a hair from the line to its picture is. A hair says "here", and the middle of photos from a whole year is no photo's time. */
  readonly hair: number;
  /** 0 to 1: how far the name of its moment has let go of the line, to come in under it, wherever on the screen it is. */
  readonly naming: number;
  /** Under it, when all it shows is of one moment. Its middle is the picture's, but at the edge of the screen. */
  readonly name: (Written & { readonly opacity: number }) | null;
  /** For `picturesIn`: ranges of `Pictures.placed`. Empty when passing. */
  readonly ranges: readonly Range[];
}

export const widthOf = ({ ratio }: Picture, size: number) => size * Math.min(WIDEST_PICTURE, Math.max(NARROWEST_PICTURE, ratio));

/** Where a photo stands, how long the time is that it may be from, and from when to when that is, which is never past now. */
function placeOf({ taken }: Picture, { profile, from, length, anchor }: Entry, zones: Zones, now: Moment) {
  if (taken) {
    const { from: first, to: last } = sinceTheBeginning(unclippedExtent(taken, zones));
    const { stops, fadesBefore, fadesAfter } = profile;
    const isInside = (fadesBefore || compare(first, stops[0].at) >= 0) && (fadesAfter || compare(last, stops[stops.length - 1].at) <= 0);
    // A clock can be a zone away. One that is further ahead is wrong.
    if (isInside && diffSeconds(first, now) < DAY_SECONDS) {
      const seconds = diffSeconds(last, first);
      return { anchor: earliest(now, add(first, seconds / 2)), seconds, first: earliest(now, first), last: earliest(now, last) };
    }
  }
  // With an end that nobody knows, it may be from any time up to now, or up to a life ago.
  const known = profile.fadesAfter ? Math.max(length, diffSeconds(now, from)) : length;
  const last = profile.fadesAfter ? now : earliest(now, add(from, length));
  const lifeAgo = add(last, -LEAST_LIFE_YEARS * YEAR_SECONDS);
  return {
    anchor,
    seconds: profile.fadesBefore ? Math.max(known, LEAST_LIFE_YEARS * YEAR_SECONDS) : known,
    first: earliest(profile.fadesBefore ? earliest(from, lifeAgo) : from, last),
    last,
  };
}

/** Two begin to slide together this far apart, and by FADE_ZOOM closer they are one. */
export const spacingFor = (size: number) => (WIDEST_PICTURE * size + PICTURE_GAP_PX) / FADE_ZOOM;

/** Each at its time, in time order. */
export function placePictures(photos: readonly Picture[], own: readonly Entry[], zones: Zones, now: Moment): PlacedPicture[] {
  const entries = new Map(own.map((entry) => [entry.item.id, entry]));
  const placed = photos.map((picture): PlacedPicture => {
    const entry = entries.get(picture.entryId)!;
    const { anchor, seconds, first, last } = placeOf(picture, entry, zones, now);
    return { picture, anchor, first, last, closest: seconds / (PICTURE_LEAVES_SCREENS * PHONE_PX), moment: momentOf(entry) };
  });
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  placed.sort(({ anchor: a, picture: p }, { anchor: b, picture: q }) =>
    compare(a, b) || byText(p.entryId, q.entryId) || p.place - q.place || byText(p.id, q.id));
  return placed;
}

/** With its middle this near to that of a picture, a name is over it. */
export const overPicture = (size: number) => (WIDEST_PICTURE * size) / 2;

/**
 * What the middle of a name that hangs close over the pictures at `anchor` has to keep clear of, or it would read as a title: every
 * stack that holds none of `entryId`, at the zooms at which it is there, and on its way into the next.
 */
export function stacksBeside({ placed, tree }: Pictures, size: number, anchor: Moment, entryId: string, closest: number): Near[] {
  const near: Near[] = [];
  const pad = overPicture(size);
  const away = (at: Moment) => diffSeconds(at, anchor);
  const todo = tree ? [{ node: tree as Node, until: Infinity, into: null as Node | null }] : [];
  while (todo.length > 0) {
    const { node, until, into } = todo.pop()!;
    // None of its photos comes near while it is there, and so no part of it does.
    const outside = Math.max(away(placed[node.first].anchor), -away(placed[node.end - 1].anchor));
    if (until <= closest || outside > until * pad) continue;
    for (const part of node.parts ?? []) todo.push({ node: part, until: node.joins, into: node });
    if (holds(placed, node, entryId)) continue;
    const from = Math.max(node.joins, node.parts ? 0 : placed[node.first].closest);
    const keepClear = (gap: number, during: Window) => {
      if (during.closest < during.widest) near.push({ during, needs: [{ gap, pad, first: 0, second: 0 }], isFirst: true, other: () => 0 });
    };
    keepClear(Math.abs(away(node.center)), { closest: from, widest: until });
    if (!into || holds(placed, into, entryId)) continue;
    const [a, b] = [away(node.center), away(into.center)];
    keepClear(a * b <= 0 ? 0 : Math.min(Math.abs(a), Math.abs(b)), { closest: Math.max(from, until / FADE_ZOOM), widest: until });
  }
  return near;
}
const holds = (placed: readonly PlacedPicture[], { first, end }: Node, entryId: string) => {
  for (let i = first; i < end; i++) if (placed[i].picture.entryId === entryId) return true;
  return false;
};

/** How they gather, at the size they are drawn at. */
export const gatherPictures = (placed: readonly PlacedPicture[], size: number): Pictures => inOrder(placed, buildTree(placed, spacingFor(size)));

/** What a photo's entry is called under its picture. The name leaves where the entry without photos would have left its lane. */
export const momentOf = ({ item, profile, text, widths, nameWidth, length }: Entry): Caption | null =>
  (profile.span ? null : { ...(item.unnamed ? NO_WORDS : { text, widths, nameWidth }), closest: length > LOOSE_SECONDS ? length / (EVENT_LEAVES_SCREENS * PHONE_PX) : 0 });

const NO_WORDS: Words = { text: "", widths: [0], nameWidth: 0 };

const sizeOf = ({ first, end }: Node) => end - first;

/**
 * The larger first, as they are seen when they join, and between equals the earlier. So what only fades in then
 * comes in underneath, however much of it there is.
 */
function largerFirst(placed: readonly PlacedPicture[], [a, b]: readonly [Node, Node], joins: number): readonly [Node, Node] {
  const seen = ({ first, end }: Node) => {
    let sum = 0;
    for (let i = first; i < end; i++) sum += strengthAt(joins, placed[i]);
    return sum;
  };
  return seen(b) > seen(a) ? [b, a] : [a, b];
}

export function inOrder(placed: readonly PlacedPicture[], tree: Tree): Pictures {
  const order: number[] = [];
  // Loops and not recursion: a tree of evenly spaced days can be thousands deep.
  const todo: (Node | Range)[] = tree ? [tree] : [];
  while (todo.length > 0) {
    const next = todo.pop()!;
    if ("joins" in next && next.parts) {
      const [large, small] = largerFirst(placed, next.parts, next.joins);
      // What stands between the two came when they had joined, and so lies under both.
      todo.push([next.parts[0].end, next.parts[1].first], small, large);
      continue;
    }
    const [first, end] = "joins" in next ? [next.first, next.end] : next;
    for (let i = first; i < end; i++) order.push(i);
  }
  return { placed, tree, order, ...ranksOf(placed, tree, order) };
}

function ranksOf(placed: readonly PlacedPicture[], tree: Tree, order: readonly number[]): Pick<Pictures, "ranks" | "apart"> {
  const entryAt = (i: number) => placed[i].picture.entryId;
  /** Where the run of photos of one entry ends that each is in. */
  const runEnds = new Uint32Array(placed.length);
  for (let i = placed.length - 1; i >= 0; i--) runEnds[i] = i + 1 < placed.length && entryAt(i) === entryAt(i + 1) ? runEnds[i + 1] : i + 1;
  const apartFrom = new Map<string, number>();
  const todo = tree ? [{ node: tree as Node, from: Infinity }] : [];
  while (todo.length > 0) {
    const { node, from } = todo.pop()!;
    if (runEnds[node.first] >= node.end) apartFrom.set(entryAt(node.first), Math.max(from, apartFrom.get(entryAt(node.first)) ?? 0));
    else for (const part of node.parts ?? []) todo.push({ node: part, from: node.joins });
  }
  const ranks = new Map<string, number>();
  for (const i of order) if (!ranks.has(entryAt(i))) ranks.set(entryAt(i), ranks.size);
  // Between two that part from each other, the one that lay on top.
  const sorted = [...ranks.keys()].sort((a, b) => (apartFrom.get(b) ?? 0) - (apartFrom.get(a) ?? 0) || ranks.get(a)! - ranks.get(b)!);
  return { ranks: new Map(sorted.map((id, rank) => [id, rank])), apart: apartFrom };
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Less than this is rounding, and not a photo. */
const NOTHING = 1e-6;
/** Weaker than this cannot be seen. */
const FAINT = 0.004;

/** Further off than this, how far makes no difference, and a sum with a photo from near the Big Bang in it would lose the px of the rest. */
const OUT_OF_SIGHT_PX = 1e6;

/** How strongly a photo shows at a zoom. */
export const strengthAt = (zoom: number, { closest }: { readonly closest: number }) =>
  closest === 0 ? 1 : clamp(Math.log(zoom / closest) / Math.log(FADE_ZOOM), 0, 1);

/** How far it pushes down what lies under it. Soon all the way, so that many fading in at once are not a blur of faint ones. */
const liftOf = (strength: number) => Math.min(1, 4 * strength);

/** The larger part of a branch goes on as the joined stack. The smaller one's slides under it, and ends there. */
interface Pile {
  readonly into: Pile | null;
  /** 0 to 1: how far it has slid under that. */
  readonly slid: number;
  x: number;
  /** Where its photos begin in `Pictures.order`. */
  start: number;
  /** How many lie on its top one. */
  under: number;
  /** Null when it is off the screen. */
  range: Range | null;
  sheets: Sheet[];
  cover: number;
  ranges: Range[];
  count: number;
  /** The same, but each photo comes in from nothing once it is counted. */
  sure: number;
}

/**
 * The stacks on the screen. As two near each other both slide, to the middle of all their photos, and
 * the smaller one's go under the larger one's. A stack stands at the middle of the photos that show, at
 * every zoom: beside the dot it reaches past it, since half a picture is wider than the time since it was taken.
 */
export function stacksAt({ placed, tree, order, ranks, apart }: Pictures, { center, secPerPx: zoom, width }: View, { y, size, name: nameY }: NonNullable<Rows["pictures"]>): Stack[] {
  if (!tree) return [];
  const n = placed.length;
  const shown = new Float64Array(n);
  // Sums up to each, so that any run of them can be weighed at once.
  const weights = new Float64Array(n + 1);
  const lifts = new Float64Array(n + 1);
  const moments = new Float64Array(n + 1);
  const counts = new Uint32Array(n + 1);
  const sures = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    shown[i] = strengthAt(zoom, placed[i]);
    weights[i + 1] = weights[i] + shown[i];
    lifts[i + 1] = lifts[i] + liftOf(shown[i]);
    moments[i + 1] = moments[i] + (shown[i] > 0 ? shown[i] * clamp(diffSeconds(placed[i].anchor, center) / zoom, -OUT_OF_SIGHT_PX, OUT_OF_SIGHT_PX) : 0);
    counts[i + 1] = counts[i] + Number(shown[i] >= 0.5);
    sures[i + 1] = sures[i] + Math.max(0, 2 * shown[i] - 1);
  }
  const weigh = ({ first, end }: Node) => weights[end] - weights[first];
  const thickness = ({ first, end }: Node) => Math.min(SHEETS, lifts[end] - lifts[first]);
  const middle = ({ first, end }: Node) => (moments[end] - moments[first]) / (weights[end] - weights[first]);
  const spacing = spacingFor(size);
  const far = width / 2 + 10 * spacing;

  const pile = (into: Pile | null, slid: number): Pile => ({ into, slid, x: 0, start: 0, under: 0, range: null, sheets: [], cover: 0, ranges: [], count: 0, sure: 0 });
  if (weigh(tree) < NOTHING) return [];
  const piles = [pile(null, 0)];
  const todo = [{ node: tree, x: middle(tree), start: 0, under: 0, own: piles[0] }];
  while (todo.length > 0) {
    const { node, x, start, under, own } = todo.pop()!;
    if (diffSeconds(placed[node.end - 1].anchor, center) / zoom < -far || diffSeconds(placed[node.first].anchor, center) / zoom > far) continue;
    if (!node.parts || node.joins <= zoom) {
      const range: Range = [node.first, node.end];
      Object.assign(own, { x, start, under, range, ranges: [range], count: counts[node.end] - counts[node.first], sure: sures[node.end] - sures[node.first] } satisfies Partial<Pile>);
      continue;
    }
    // The larger is the one that the order begins with.
    const [a, b] = node.parts;
    const [large, small] = order[start] >= b.first ? [b, a] : [a, b];
    const smallStart = start + sizeOf(large);
    // When all of one part has faded, the other one is all there is.
    if (weigh(small) < NOTHING) {
      todo.push({ node: large, x, start, under, own });
      continue;
    }
    if (weigh(large) < NOTHING) {
      todo.push({ node: small, x, start: smallStart, under, own });
      continue;
    }
    const slid = smooth(clamp(1 - Math.log(node.joins / zoom) / Math.log(FADE_ZOOM), 0, 1));
    const from = middle(node);
    const at = (part: Node) => x + (middle(part) - from) * (1 - slid);
    const joining = pile(own, slid);
    piles.push(joining);
    todo.push({ node: large, x: at(large), start, under, own });
    todo.push({ node: small, x: at(small), start: smallStart, under: under + slid * thickness(large), own: joining });
  }

  // Later piles end in earlier ones, so going backwards settles each before it is passed on.
  for (let i = piles.length - 1; i > 0; i--) {
    const { into, slid, range, ranges, count, sure } = piles[i];
    if (!range || !into?.range) continue;
    // Halfway, its photos are handed over.
    if (slid < 0.5) continue;
    into.sure += (2 * slid - 1) * sure;
    into.ranges.push(...ranges);
    into.count += count;
    piles[i].ranges = [];
    piles[i].count = 0;
  }

  for (const one of piles) {
    const { start, under, range, sheets, into, slid } = one;
    if (!range) continue;
    let depth = under;
    let topStrength = 0;
    for (let i = start; i < start + range[1] - range[0] && depth < SHEETS; i++) {
      const strength = shown[order[i]];
      if (strength < FAINT) continue;
      const { picture } = placed[order[i]];
      const opacity = strength * Math.min(1, SHEETS - depth);
      if (opacity >= FAINT) sheets.push({ picture, width: widthOf(picture, size), depth, opacity });
      topStrength ||= strength;
      depth += liftOf(strength);
    }
    if (sheets.length === 0) continue;
    const [top, next = top] = sheets;
    const cover = next.width + (top.width - next.width) * topStrength;
    one.cover = into?.cover ? cover + (into.cover - cover) * slid : cover;
  }
  // Also one that is wholly out of sight under another, since what it holds is still of something else.
  const standing = piles.filter(({ range }) => range).map((one) => ({ ...one, x: width / 2 + one.x }));
  const named = standing.map(({ x, range, start, sheets }) => {
    const { picture } = sheets[0] ?? placed[order[start]];
    const wide = widthOf(picture, size);
    const { moment, strength } = onlyMoment(placed, shown, range!, picture.entryId);
    const { text, widths, nameWidth: whole, closest } = moment ?? { ...NO_WORDS, closest: 0 };
    // One whose photos never lie with others is smallest where a life is one number.
    const nameSize = fittedAt(zoom, Math.min(LIFE_GATHERS, apart.get(picture.entryId) ?? 0), UNDER_PICTURES, slowestFor(UNDER_PICTURES));
    return {
      x, wide, entryId: picture.entryId, rank: ranks.get(picture.entryId)!, text, widths, size: nameSize, width: whole * nameSize, strength: strength * strengthAt(zoom, { closest }),
      picture: { left: x - wide / 2, right: x + wide / 2, opacity: Math.min(1, weights[range![1]] - weights[range![0]]) },
    };
  });
  /**
   * How much of a name can show at `mine` beside all the others. It comes in over that many px of clear space, or as what is too near
   * fades, and has let go of its hair before either: that is the same with `letsGo`.
   */
  const roomFor = (i: number, mine: Edges, places: readonly Edges[], over: number, before: readonly number[], letsGo = false) => {
    const { x, entryId, rank } = named[i];
    const early = letsGo ? LETS_GO_PX : 0;
    const inTheWay = (opacity: number) => (letsGo ? clamp((opacity - 1 + LETS_GO) / LETS_GO, 0, 1) : Math.min(1, opacity / (1 - LETS_GO)));
    let room = 1;
    named.forEach((other, k) => {
      if (k === i) return;
      room = Math.min(room, besides(mine, { ...other.picture, opacity: inTheWay(other.picture.opacity) }, over, NAME_TO_PICTURE_PX - early));
      if (other.strength > 0 && other.entryId === entryId) {
        // One moment, seen twice. The one that the other goes under keeps the name.
        const apart = clamp((Math.abs(other.x - x) - NAMED_AGAIN_PX) / over, 0, 1);
        if (k < i) room = Math.min(room, 1 - before[k] * (1 - apart));
        return;
      }
      // One of the two keeps its name, and always the same one.
      if (other.text !== "" && other.rank < rank) room = Math.min(room, besides(mine, { ...places[k], opacity: inTheWay(other.strength) }, over, PICTURE_NAME_GAP_PX - early));
    });
    return room;
  };
  const around = (x: number, wide: number): Edges => ({ left: x - wide / 2, right: x + wide / 2 });
  // First how far each has swelled, all in the middle under their pictures: by the zoom, and not by where one looks from.
  const homes = named.map(({ x, width: whole }) => around(x, whole));
  const shares: number[] = [];
  /** How far each has let go of its hair: all the way just before it begins to show under its picture. */
  const lets: number[] = [];
  named.forEach(({ x, width: whole }, i) => {
    const least = whole * swelling(0, UNDER_PICTURES);
    shares.push(roomFor(i, around(x, least), homes, PICTURE_NAME_FADE_PX + (whole - least) / 2, shares));
    lets.push(roomFor(i, around(x, least), homes, LETS_GO_PX, shares, true));
  });
  // Then where it is. At the edge of the screen it moves in, as far as its picture reaches, and goes as that leaves or as it meets another there.
  const placeIn = ({ x, wide }: (typeof named)[number], nameWidth: number): Edges => {
    const [low, high] = [Math.min(NAME_INSET_PX, x - wide / 2), Math.max(width - NAME_INSET_PX, x + wide / 2) - nameWidth];
    const left = clamp(x - nameWidth / 2, Math.min(low, high), Math.max(low, high));
    return { left, right: left + nameWidth };
  };
  const whole = named.map((one) => placeIn(one, one.width));
  const names: { left: number; right: number; size: number; opacity: number }[] = [];
  const opacities: number[] = [];
  named.forEach((one, i) => {
    const share = swelling(shares[i], UNDER_PICTURES);
    const at = placeIn(one, one.width * share);
    const { x, wide } = one;
    const seen = clamp((Math.min(width, x + wide / 2) - Math.max(0, x - wide / 2)) / (wide / 2), 0, 1);
    opacities.push(one.text ? Math.min((one.strength - LETS_GO) / (1 - LETS_GO), shares[i], roomFor(i, at, whole, PICTURE_NAME_FADE_PX, opacities)) * seen : 0);
    names.push({ ...at, size: one.size * share, opacity: opacities[i] });
  });
  /** By how far the photos of a stack are from where it stands, each as much as it shows, and how loose the time of the one on top is. */
  const hairOf = (x: number, range: Range, top: Picture) => {
    const xOf = (at: Moment) => width / 2 + diffSeconds(at, center) / zoom;
    let hair = 1;
    for (let i = range[0]; i < range[1] && hair > 0; i++) {
      if (shown[i] < FAINT) continue;
      const loose = placed[i].picture === top ? (diffSeconds(placed[i].last, placed[i].first) / zoom - MIN_SHAPE_PX) / 2 : 0;
      const away = Math.max(loose, Math.abs(xOf(placed[i].anchor) - x));
      hair = Math.min(hair, 1 - shown[i] * clamp((away - TRUE_PX) / (UNTRUE_PX - TRUE_PX), 0, 1));
    }
    return hair;
  };
  /** How much of what it slides under is there. */
  const coverOf = (into: Pile | null) => (into?.range ? Math.min(1, weights[into.range[1]] - weights[into.range[0]]) : 0);
  // Turned around, so that the ones that lie under others come first.
  return standing.flatMap(({ x, sheets, cover, range, ranges, count, sure, slid, into }, i): Stack[] => {
    const { text, widths } = named[i];
    const { left, right, size: nameSize } = names[i];
    const { opacity } = names[i];
    if (sheets.length === 0 || Math.max(x + size, right) < 0 || Math.min(x - size, left) > width) return [];
    return [{
      count, passing: count === 0, x, y, size, sheets, cover, ranges,
      hair: hairOf(x, range!, sheets[0].picture) * (1 - slid * coverOf(into)) * sheets[0].opacity, naming: text ? Math.min(named[i].strength / LETS_GO, lets[i]) : 0,
      name: opacity < FAINT ? null : { text, widths, left, width: right - left, align: alignTo(x, left, right - left), y: nameY + NAME_TALL_PX * (Math.min(nameSize, RISES_TO) - 1), opacity, size: nameSize },
      // Gone before the larger one is over it.
      counted: clamp(sure - 1, 0, 1) * clamp(1 - 4 * slid, 0, 1),
    }];
  }).reverse();
}

/** Where a picture comes as it is nearer to its time, or goes, its name is under it only from this strength on. Until then it hangs from the line. */
const LETS_GO = 0.4;

interface Edges {
  readonly left: number;
  readonly right: number;
}

interface Taken extends Edges {
  readonly opacity: number;
}

/** How strongly a name can show beside something: when they are too near, only as far as that has faded, and all of it `over` px further off. */
function besides(name: Edges, { left, right, opacity }: Taken, over: number, gap = PICTURE_NAME_GAP_PX): number {
  const clear = clamp((Math.max(name.left - right, left - name.right) - gap) / over, 0, 1);
  return 1 - opacity * (1 - clear);
}

/** The moment that all the photos in a range are of, as strongly as it shows more than any others do. */
function onlyMoment(placed: readonly PlacedPicture[], shown: Float64Array, [first, end]: Range, entryId: string): { moment: Caption | null; strength: number } {
  let moment: Caption | null = null;
  let mine = 0;
  let others = 0;
  for (let i = first; i < end && others < 1; i++) {
    if (placed[i].picture.entryId !== entryId) others += shown[i];
    else {
      ({ moment } = placed[i]);
      mine = Math.max(mine, shown[i]);
    }
  }
  return { moment, strength: moment ? Math.max(0, mine - others) : 0 };
}

/** What a stack holds right now, in time order. */
export function picturesIn({ placed }: Pictures, { ranges }: Stack, { secPerPx }: View): Picture[] {
  return ranges.toSorted((a, b) => a[0] - b[0]).flatMap(([first, end]) =>
    placed.slice(first, end).filter((one) => strengthAt(secPerPx, one) >= 0.5).map(({ picture }) => picture));
}
