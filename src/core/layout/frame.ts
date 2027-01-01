// The fast half: run it every frame. It only moves, fades, and cuts to the screen what prepare()
// decided. Every coordinate it gives is on the screen or a little past its edge.

import { diffSeconds, earliest, type Moment, type View } from "../time";
import { namesClearOf } from "./clear";
import type { Place, Window } from "./lanes";
import { overPicture, stacksAt, type Stack } from "./pictures";
import { riseAt, specksAt, type Speck } from "./points";
import { countsFor, isOnlyNow, isTitle, lasting, MORE_DIGITS, type Entry, type Item, type Prepared } from "./prepare";
import { SEEN, type Profile } from "./profile";
import { alignTo, type Written } from "./words";
import { passesFrom, ramp, sizeAt, sizesOf, stays } from "./size";
import { ARRIVES_EARLY, DOT_PX, FADE_ZOOM, FROM_DOT_PX, GAP_PX, HAIR_PAD_PX, HAND_ZOOM, HANG_GAP_PX, LANE_PX, MIN_SHAPE_PX, MORE_FADE_PX, MORE_GAP_PX, NAME_INSET_PX, NAME_TALL_PX, OPEN_PX, OVER_YIELDS_SCREENS, PHONE_PX, SPAN_YIELDS_SCREENS, TOUCHABLE, UNKNOWN_FADE_PX } from "./tuning";

export interface ShapeStop {
  readonly x: number;
  /** 0 to 1, before the mark's opacity. */
  readonly alpha: number;
}

export interface Mark {
  readonly item: Item;
  readonly span: boolean;
  readonly lane: number;
  /** Px from the line, negative, since spans and history are above it. 0 on the line itself. The name's baseline is `nameRise` of its size above it. */
  readonly y: number;
  /** The shape's ends. */
  readonly left: number;
  readonly right: number;
  /** The part of the shape that a finger finds, where that is not all of it: a button lies over the rest. */
  readonly touch?: readonly [left: number, right: number];
  /** How strong it is along its length, left to right. Never empty. */
  readonly stops: readonly ShapeStop[];
  /**
   * 1 when an event is too small on the screen to have a length and is drawn as a dot at `center`, 0
   * when it is drawn as its stops, and in between while it opens up. Always 0 for a span.
   */
  readonly dot: number;
  readonly center: number;
  /** How thick to draw it, as a share of what it is elsewhere. Its place and length are what they are. */
  readonly size: number;
  /** For all of it, name included. */
  readonly opacity: number;
  /** In a single lane: the zoom at which it changes places with another. The two together are as strong as one. */
  readonly changesAt?: readonly number[];
  readonly name: {
    readonly text: string;
    readonly left: number;
    /** At its size. */
    readonly width: number;
    readonly opacity: number;
    /** Of its letters, as a share of what they are elsewhere. */
    readonly size: number;
    /** Px it may reach past the dot, for one that swells as one goes through it. Left out for all others. */
    readonly pastDot?: number;
  } | null;
}

/** The name of a moment, hanging from its point on the line. */
export interface Hang extends Written {
  readonly item: Item;
  /** At the same time: the name speaks for these too. */
  readonly also: readonly Item[];
  readonly depth: number;
  /** Its point. */
  readonly x: number;
  readonly opacity: number;
  /** Of its hair, as a share of that. Less for a time that is loose, since a hair says "here". */
  readonly hair: number;
}

export interface Layout {
  /** A person's spans and history, above the line. */
  readonly marks: readonly Mark[];
  /** All of the person's spans as one, from so far out that none of them can show. */
  readonly life: { readonly left: number; readonly right: number; readonly y: number; readonly opacity: number } | null;
  readonly hangs: readonly Hang[];
  /** The person's photos, those that lie under others first. */
  readonly stacks: readonly Stack[];
  /** On the line itself, where each moment and each photo is. */
  readonly specks: readonly Speck[];
  /** How many of the person's spans are in this view and have no lane here. */
  readonly more: {
    readonly count: number;
    readonly left: number;
    /** About how wide the words for it are. */
    readonly width: number;
    readonly y: number;
    readonly opacity: number;
  } | null;
  /** Px that the person's spans push history up. */
  readonly rise: number;
}

/** Shapes are cut here, past the screen's edge. A canvas gradient fails on very large numbers. */
const EDGE_PX = 40;
/** Weaker than this cannot be seen. */
const FAINT = 0.004;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Most of its strength comes early, while it is small, so that one sees it swell and not fade in. */
const arriving = (share: number) => (share === 0 || share === 1 ? share : 1 - (1 - share) ** ARRIVES_EARLY);

/** Fades in and out inside the window, so nothing is ever drawn where it would not fit. What comes `evenly` does so as something else goes, and `passes` is where one begins to go through it. */
const strength = (window: Window | null, zoom: number, evenly = false, passes = 0, { gives, takes }: Pick<Place, "gives" | "takes"> = {}) => {
  if (!window) return 0;
  const come = ramp(window.widest / zoom);
  const here = Math.min(gives === undefined ? stays(zoom, window.closest, passes) : 1 - handed(gives, zoom), evenly ? come : arriving(come));
  return takes === undefined ? here : Math.min(here, handed(takes, zoom));
};
/** How far, of two that change places at the zoom `at`, the one closer in has come. */
const handed = (at: number, zoom: number) => clamp(0.5 + Math.log(at / zoom) / Math.log(HAND_ZOOM), 0, 1);
/** Where one begins to go through an entry. A moment is no stretch, unless it is only known to a day or so. */
const passesAt = (entry: Entry) => {
  const { place } = entry;
  return place ? passesFrom({ closest: place.shape.closest, widest: (place.name ?? place.shape).widest }, lasting(entry)) : 0;
};

/**
 * How much a hidden span has to be counted, 0 to 1: a person looking at its time would expect
 * it here. What is wide for that is hidden only while you are far inside it, and shows from further out.
 */
function missed(entry: Entry, zoom: number): number {
  const { item, place } = entry;
  const screens = countsFor(entry) / (PHONE_PX * zoom);
  const most = item.timing.end === "ongoing" ? SPAN_YIELDS_SCREENS : OVER_YIELDS_SCREENS;
  // Some find a lane only when one is inside them already (`nameWhilePassing`). Until then they are as far out of scale as the rest.
  const comesLate = place !== null && lasting(entry) > most * PHONE_PX * place.shape.widest;
  if (place && !comesLate && zoom > place.shape.closest * FADE_ZOOM) return 1;
  return ramp((most * FADE_ZOOM) / screens);
}

const isSpan = ({ item }: Entry) => item.timing.end !== null;

/** How strongly a span shows in its lane, and how fully it is in `more`. It begins to be once it is half gone from its lane. */
function whereabouts(entry: Entry, zoom: number): { shown: number; counted: number } {
  const { place } = entry;
  const passes = passesAt(entry);
  const shown = strength(place && place.shape, zoom, false, passes, place ?? {});
  const hidden = 1 - 2 * shown;
  // What one goes through is around one, and not missing.
  return { shown, counted: zoom < passes || hidden <= 0 ? 0 : hidden * missed(entry, zoom) };
}

/** How much of the screen an own item covers. What stands at the dot counts as a little stretch before it. */
function pxOnScreen({ from, to }: Entry, { center, secPerPx, width }: View, now: Moment): number {
  const x = (at: Moment) => width / 2 + diffSeconds(earliest(at, now), center) / secPerPx;
  const right = x(to);
  const left = Math.min(x(from), right - EDGE_PX);
  return Math.min(right, width) - Math.max(left, 0);
}

/** `rise` is for history that stands over someone's spans, which are laid out apart. */
export function layout(prepared: Prepared, view: View, now: Moment, rise = 0): Layout {
  const { own, history, rows } = prepared;
  const { center, secPerPx: zoom, width } = view;
  const xOf = (at: Moment) => width / 2 + diffSeconds(at, center) / zoom;
  const dotX = xOf(now);
  const reach = (width / 2 + UNKNOWN_FADE_PX + EDGE_PX) * zoom;
  const lift = riseAt(prepared.held, zoom);

  const marks: Mark[] = [];
  const show = (entry: Entry, laneRows: readonly number[], opacity: number, up = 0) => {
    const { place } = entry;
    if (!place || opacity < FAINT) return;
    const sizes = sizesOf(entry.item);
    const passes = passesAt(entry);
    // What is only at the dot has no line for its name to lie in, so it gets no larger than there is room for.
    const growth = isOnlyNow(entry.item) ? { passes: 0, until: place.shape.closest } : { passes, until: entry.profile.span ? passes : 0 };
    const sizeIn = ({ widest }: Window) => sizeAt(zoom, widest, sizes, growth);
    const nameSize = place.name ? sizeIn(place.name) : 1;
    // What it swells by hangs over the dot, where nothing else is, so that it does not lose its first letters at the edge.
    const swells = place.name && growth.passes > zoom && entry.item.timing.end === "ongoing" ? nameSize - sizeAt(growth.passes, place.name.widest, sizes, growth) : 0;
    // `markOf` drops what is off the screen, by its exact place. Thousands are worth a quick look first.
    const past = reach + entry.nameWidth * nameSize * zoom;
    if (diffSeconds(center, entry.to) > past || diffSeconds(earliest(entry.from, now), center) > past) return;
    // The mark's own strength is on it too. Both at once, and it would come in twice as fast.
    const nameOpacity = Math.min(1, strength(place.name, zoom, false, place.name?.closest === place.shape.closest ? passes : 0, place) / opacity);
    const mark = markOf(entry, xOf, dotX, width, opacity, place.lane, laneRows[place.lane] - up, nameOpacity, sizeIn(place.shape), nameSize, swells * entry.nameWidth);
    const changesAt = [place.gives, place.takes].filter((at) => at !== undefined);
    if (mark) marks.push(changesAt.length > 0 ? { ...mark, changesAt } : mark);
  };
  const risen = Math.max(lift, rise);
  for (const entry of history) {
    if (!entry.place) continue;
    // The furthest lanes go as they rise to the words at the top.
    const room = clamp(1 - (risen - rows.history[entry.place.lane] - rows.highest) / (LANE_PX / 2), 0, 1);
    if (room > 0) show(entry, rows.history, room * strength(entry.place.shape, zoom, false, passesAt(entry)), risen);
  }
  const ownFrom = marks.length;
  // Further out than this all of them together are `life`.
  const apart = 1 - ramp((zoom * FADE_ZOOM) / prepared.gathers);
  let hiddenCount = 0;
  let hiddenWeight = 0;
  // A plain loop: with thousands of entries in every frame it is worth it.
  for (let i = 0; i < own.length; i++) {
    const entry = own[i];
    if (!isSpan(entry)) continue;
    const { shown, counted } = whereabouts(entry, zoom);
    if (shown >= FAINT) show(entry, rows.own, shown);
    if (counted === 0 || apart === 0) continue;
    const px = pxOnScreen(entry, view, now);
    if (px <= 0) continue;
    // As strong as the one that shows most, since two that come at once are no reason to hurry.
    hiddenWeight = Math.max(hiddenWeight, apart * counted * Math.min(1, px / EDGE_PX));
    hiddenCount += 1;
  }
  const moreWidth = MORE_DIGITS * prepared.digitWidth;
  const more = hiddenCount === 0 ? null : { count: hiddenCount, width: moreWidth, left: width - rows.moreFromRight - moreWidth, y: rows.more, opacity: hiddenWeight };
  const isInLane = rows.more < 0;
  if (more && isInLane) besideWords(marks, ownFrom, rows.own.length - 1, { px: more.width + MORE_GAP_PX + rows.moreFromRight, opacity: more.opacity }, width, dotX);

  const lying = rows.pictures && prepared.pictures ? stacksAt(prepared.pictures, view, rows.pictures) : [];
  const stacks = more && !isInLane ? namesClearOf(lying, { left: more.left, right: width, top: more.y - NAME_TALL_PX, bottom: more.y }, more.opacity) : lying;
  const hangs = hangsAt(prepared, view, now, stacks);
  return {
    marks: marks.filter(({ opacity }) => opacity >= FAINT),
    life: lifeAt(prepared, xOf, dotX, width, 1 - apart),
    hangs,
    stacks: stacks.map((stack) => (stack.hair === 0 ? stack : { ...stack, hair: stack.hair * besideNames(stack.x, hangs) })),
    specks: specksAt(prepared.points, view, now),
    more,
    rise: lift,
  };
}

/** How strongly a hair shows that would run down at `x`: none of it through a name. */
const besideNames = (x: number, names: readonly Pick<Hang, "left" | "width" | "opacity">[]) =>
  names.reduce((free, { left, width, opacity }) => Math.min(free, 1 - Math.min(1, 2 * opacity) * clamp(1 - (Math.max(left - x, x - left - width) - HAIR_PAD_PX) / HAIR_PAD_PX, 0, 1)), 1);

/** The names of moments that hang from their points. One whose picture gets its name under it gives it up first, so that it can never be read twice. */
function hangsAt({ own, rows, pictures }: Prepared, { center, secPerPx: zoom, width: screen }: View, now: Moment, stacks: readonly Stack[]): Hang[] {
  const named = new Map<string, number>();
  for (const { naming, sheets: [{ picture }] } of stacks) if (naming > 0) named.set(picture.entryId, Math.max(naming, named.get(picture.entryId) ?? 0));
  const xOf = (at: Moment) => screen / 2 + diffSeconds(at, center) / zoom;
  const dotX = xOf(now);
  const hangs: (Hang & { home: number })[] = [];
  for (let i = 0; i < own.length; i++) {
    const entry = own[i];
    const { item, also, place, anchor, text, widths, nameWidth, from, to, pictured } = entry;
    if (isSpan(entry) || !place?.name || zoom >= place.name.widest || zoom <= place.name.closest) continue;
    const x = Math.min(dotX, xOf(anchor));
    const begin = Math.min(dotX, xOf(from));
    const end = Math.min(dotX, xOf(to));
    // It goes as the last of its time leaves the screen.
    const seen = clamp(1 + Math.min(end, screen - begin) / NAME_INSET_PX, 0, 1);
    if (seen === 0) continue;
    const size = sizeAt(zoom, place.name.widest, sizesOf(item), { passes: 0, until: 0 });
    const width = nameWidth * size;
    const home = Math.min(x - width / 2, dotX + DOT_PX - width);
    // At the edge of the screen it moves in, as far as its point or the time around that reaches.
    const inside = clamp(home, NAME_INSET_PX, screen - NAME_INSET_PX - width);
    const left = Math.min(clamp(inside, Math.min(begin, x - width + HAIR_PAD_PX), Math.max(end - width, x - HAIR_PAD_PX)), dotX + DOT_PX - width);
    const opacity = strength(place.name, zoom, pictured !== null) * (1 - (named.get(item.id) ?? 0)) * seen;
    if (opacity < FAINT) continue;
    const open = clamp((end - begin - MIN_SHAPE_PX) / (OPEN_PX - MIN_SHAPE_PX), 0, 1);
    hangs.push({ item, also, depth: place.lane, x, text, widths, left, width, align: alignTo(x, left, width), y: rows.names[place.lane], size, opacity, hair: pictured === null ? 1 - open : 1, home });
  }
  // Only names in their own places are sure to be clear of each other. Of two, the one that has moved further gives way.
  const lastDepth = ({ depth, widths }: Hang) => depth + (widths.length > 1 ? rows.takes : 1) - 1;
  const movedBy = ({ left, home }: (typeof hangs)[number]) => Math.abs(left - home);
  return hangs.map(({ home, ...hang }) => {
    const moved = Math.abs(hang.left - home);
    if (moved === 0) return hang;
    const beside = hangs.reduce((least, other) => {
      if (other.item === hang.item) return least;
      const clear = (from: number, to: number, pad: number) => 1 - other.opacity * clamp(1 - Math.max(from - hang.left - hang.width, hang.left - to) / pad, 0, 1);
      if (other.depth <= lastDepth(hang) && hang.depth <= lastDepth(other)) return movedBy(other) > moved ? least : Math.min(least, clear(other.left, other.left + other.width, HANG_GAP_PX));
      return other.depth > hang.depth && other.hair > 0 ? Math.min(least, clear(other.x, other.x, HAIR_PAD_PX)) : least;
    }, 1);
    // Nor does it come to stand over a picture that is not its own.
    const free = !rows.pictures || !isTitle(rows, rows.names[lastDepth(hang)]) ? beside : stacks.reduce((least, { x, ranges, sheets: [top] }) => {
      const clearAt = (left: number) => clamp((Math.abs(left + hang.width / 2 - x) - overPicture(rows.pictures!.size)) / NAME_INSET_PX + 1, 0, 1);
      const over = top.opacity * (clearAt(home) - clearAt(hang.left));
      return over <= 0 || ranges.some(([first, end]) => pictures!.placed.slice(first, end).some(({ picture }) => picture.entryId === hang.item.id)) ? least : Math.min(least, 1 - over);
    }, beside);
    return { ...hang, opacity: hang.opacity * free };
  }).filter(({ opacity }) => opacity >= FAINT);
}

/** All of a person's spans as one short stretch over the dates, from the first of it to the last, once no one of them can be told from the next. It goes as all of it is as good as now. */
function lifeAt({ life, rows }: Prepared, xOf: (at: Moment) => number, dotX: number, width: number, opacity: number): Layout["life"] {
  if (!life || opacity < FAINT) return null;
  const right = Math.min(dotX, xOf(life.to));
  const left = Math.min(xOf(life.from), right - MIN_SHAPE_PX);
  const shown = opacity * clamp((dotX - left) / FROM_DOT_PX - 1, 0, 1);
  return right < 0 || left > width || shown < FAINT ? null : { left, right, y: rows.life, opacity: shown };
}

/**
 * The marks of a lane that has the words for how many more there are at its right end, which take so many px there, as far as
 * they show. A line runs on to the edge of the screen, since an end there would say when. Its name moves in, clear of those
 * words and its neighbors, and where it has no room it fades and the line stays. A dot fades before it is under them.
 */
function besideWords(marks: Mark[], first: number, lane: number, words: { px: number; opacity: number }, width: number, dotX: number) {
  if (words.opacity === 0) return;
  const row = marks.map((mark, i) => ({ mark, i })).filter(({ mark, i }) => i >= first && mark.lane === lane).sort((a, b) => a.mark.center - b.mark.center);
  /** Where the lane ends beside them. */
  const end = width - words.px;
  /** From how it is without the words to how it is beside them, as they come. */
  const asTheyCome = (without: number, beside: number) => without + words.opacity * (beside - without);
  // A finger finds the words where they can be read, and not the line under them.
  const touchEnd = words.opacity >= TOUCHABLE ? end : width;
  const near = (gap: number, opacity: number) => 1 - opacity * clamp(1 - gap / GAP_PX, 0, 1);
  row.forEach(({ mark, i }, k) => {
    const { left, right, dot, center, name } = mark;
    const opacity = mark.opacity * (1 - dot * (1 - asTheyCome(1, shareBefore(end, center + MIN_SHAPE_PX / 2))));
    marks[i] = { ...mark, opacity, touch: [left, Math.min(right, touchEnd)] };
    if (!name) return;
    // A name passes the dot by no more than it swells, and goes as its line leaves the part of the lane that names have.
    const beside = Math.min(name.left, end - name.width, dotX + (name.pastDot ?? 0) - name.width);
    const besideFree = Math.min(shareBefore(end, beside + name.width), clamp((end - left) / MORE_FADE_PX + 1, 0, 1));
    // One that would go further than that is gone there, and so need not hurry.
    const at = asTheyCome(name.left, Math.max(beside, name.left - name.width - MORE_FADE_PX));
    // On its way it can still reach under the words.
    let free = asTheyCome(1, Math.min(besideFree, shareBefore(end, at + name.width)));
    row.forEach((other, n) => {
      if (n === k || (n > k && at <= name.left)) return;
      // Those before it have moved already.
      const it = marks[other.i];
      if (mark.changesAt?.some((at) => it.changesAt?.includes(at))) return;
      const gapTo = (from: number, to: number) => (n < k ? at - to : from - at - name.width);
      free = Math.min(free, near(gapTo(it.left, it.right), it.opacity));
      if (it.name) free = Math.min(free, near(gapTo(it.name.left, it.name.left + it.name.width), it.opacity * it.name.opacity));
    });
    marks[i] = { ...marks[i], name: { ...name, left: at, opacity: name.opacity * free } };
  });
}

/** Where an entry falls on the line itself, whether or not it shows in a lane. Null when it is off the screen. */
export function trace(entry: Entry, view: View, now: Moment): Mark | null {
  const xOf = (at: Moment) => view.width / 2 + diffSeconds(at, view.center) / view.secPerPx;
  return markOf(entry, xOf, xOf(now), view.width, 1, -1, 0, 0);
}

function markOf(
  { item, profile, text, nameWidth: whole }: Entry,
  xOf: (at: Moment) => number,
  dotX: number,
  width: number,
  opacity: number,
  lane: number,
  y: number,
  nameOpacity: number,
  size = 1,
  nameSize = 1,
  pastDot = 0,
): Mark | null {
  const nameWidth = whole * nameSize;
  const points = pointsOf(profile, xOf, dotX);
  let left = points[0].x;
  let right = Math.min(dotX, points[points.length - 1].x);
  left = Math.min(left, right);
  const length = right - left;
  const middle = (left + right) / 2;
  const tiny = length < MIN_SHAPE_PX;
  if (tiny) {
    // A dot stands at its time, also right at the present. A stretch ends there.
    right = Math.min(profile.span ? dotX : Infinity, middle + MIN_SHAPE_PX / 2);
    left = right - MIN_SHAPE_PX;
  }
  // A wide shape's name keeps to the screen, as far as the shape reaches.
  const seen = points.filter((p) => p.alpha >= SEEN);
  const seenLeft = tiny ? left : Math.min(seen[0].x, right);
  const seenRight = tiny ? right : Math.min(seen[seen.length - 1].x, right);
  let nameLeft = seenLeft + clamp(NAME_INSET_PX - seenLeft, 0, Math.max(0, seenRight + pastDot - seenLeft - nameWidth));
  nameLeft = Math.min(nameLeft, dotX + pastDot - nameWidth);
  const named = nameOpacity >= FAINT;
  if (right < -EDGE_PX && (!named || nameLeft + nameWidth < 0)) return null;
  if (left > width + EDGE_PX && (!named || nameLeft > width)) return null;

  const small = 1 - clamp((length - MIN_SHAPE_PX) / (OPEN_PX - MIN_SHAPE_PX), 0, 1);
  const dot = profile.span ? 0 : small;
  const onScreen = (x: number) => clamp(x, -EDGE_PX, width + EDGE_PX);
  const from = onScreen(left);
  const to = onScreen(right);
  // The shape can be off the screen while its name is still on it.
  const flat = tiny || from === to;
  return {
    item,
    span: profile.span,
    lane,
    y,
    left: from,
    right: to,
    // An end nobody knows still fades, however short: a solid one at the dot would say it is going on.
    stops: flat ? [{ x: from, alpha: profile.fadesBefore ? 0 : 1 }, { x: to, alpha: profile.fadesAfter ? 0 : 1 }]
      : cut(profile.span && !profile.fadesBefore && !profile.fadesAfter ? firmed(points, small) : points, from, to),
    dot,
    center: onScreen((left + right) / 2),
    size,
    opacity,
    name: named ? { text, left: nameLeft, width: nameWidth, opacity: nameOpacity, size: nameSize, ...(pastDot > 0 && { pastDot }) } : null,
  };
}

function pointsOf({ stops, fadesBefore, fadesAfter }: Profile, xOf: (at: Moment) => number, dotX: number): ShapeStop[] {
  let points = stops.map(({ at, alpha }) => ({ x: xOf(at), alpha }));
  // Still going, and nobody knows since when: the dot is its one known end.
  if (fadesBefore && points[0].x > dotX) points = [{ x: dotX, alpha: 1 }];
  if (fadesBefore) {
    const begin = points[0].x;
    points.unshift(...FADE.map(([t, alpha]) => ({ x: begin - t * UNKNOWN_FADE_PX, alpha })));
  }
  if (fadesAfter) {
    // It fades out completely before the dot. Reaching it would say the span is still going.
    const end = points[points.length - 1].x;
    const room = clamp(dotX - end, 0, UNKNOWN_FADE_PX);
    points.push(...FADE.toReversed().map(([t, alpha]) => ({ x: end + t * room, alpha })));
  }
  return points;
}
/** From nothing, in shares of the fade's length, up to the solid part. */
const FADE = [[1, 0], [0.8, 0.1], [0.6, 0.35], [0.4, 0.65], [0.2, 0.9]] as const;

/** A span too small for its slopes to be seen is solid, and they appear as it grows. */
const firmed = (points: readonly ShapeStop[], small: number): readonly ShapeStop[] =>
  small === 0 ? points : points.map(({ x, alpha }) => ({ x, alpha: alpha + (1 - alpha) * small }));

/** The part of a shape between two places, with its strength at both. */
function cut(points: readonly ShapeStop[], left: number, right: number): ShapeStop[] {
  const at = (x: number) => {
    const i = points.findIndex((p) => p.x >= x);
    if (i < 0) return points[points.length - 1].alpha;
    if (i === 0) return points[0].alpha;
    const [a, b] = [points[i - 1], points[i]];
    const t = b.x === a.x ? 1 : (x - a.x) / (b.x - a.x);
    return a.alpha * (1 - t) + b.alpha * t;
  };
  return [
    { x: left, alpha: at(left) },
    ...points.filter((p) => p.x > left && p.x < right),
    { x: right, alpha: at(right) },
  ];
}

/** What `more` counts. */
export function moreItems(prepared: Prepared, view: View, now: Moment): Item[] {
  if (view.secPerPx >= prepared.gathers) return [];
  return prepared.own
    .filter((entry) => isSpan(entry) && whereabouts(entry, view.secPerPx).counted > 0 && pxOnScreen(entry, view, now) > 0)
    .map((entry) => entry.item);
}

/** How strongly something can show that ends at `to`: all of it before the end of the row, and less as it runs past. */
const shareBefore = (end: number, to: number) => clamp(1 - (to - end) / MORE_FADE_PX, 0, 1);
