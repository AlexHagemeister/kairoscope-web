// The slow half: run it when the entries, the time zone, or the screen's height change.

import { add, BIG_BANG, compare, diffSeconds, earliest, isSinceDate, labelBaseline, latest, tickReach, YEAR_SECONDS, type LineTiming, type Moment, type Zones } from "../time";
import { assignLanes, handOver, Hooks, stayWhenClose, stayWhenFar, within, type Lane, type Place, type Placed, type Request, type Window } from "./lanes";
import { gatherPictures, momentOf, placePictures, stacksBeside, type Picture, type Pictures } from "./pictures";
import { heldBy, pointsOf, type Point } from "./points";
import { profileOf, SEEN, type Profile } from "./profile";
import { passesFrom, sizesOf, stays } from "./size";
import { fit, wrap, wrapShared, type Measure, type Words } from "./words";
import {
  APART_PX, CLOSEST_LATE, DEPTH_PX, EARLIEST_SEC_PER_PX, EVENT_LEAVES_SCREENS, FADE_ZOOM, FROM_DOT_PX, FURTHEST_SEC_PER_PX, HISTORY_FROM_BIG_BANG_PX, HANDS_OVER, HISTORY_GAP_PX, INSIDE_SCREENS, LANE_PX, LARGEST, LARGEST_PICTURE_NAME,
  LEAST_AGE_SECONDS, LEAST_LIFE_YEARS, LEAST_PICTURE_PX, LIFE_PX, LINE_PX, LOOSE_SECONDS, MAX_HISTORY_LANES, MAX_NAME_PX, MAX_OWN_LANES, MAX_PICTURE_NAME_PX, MAX_SHARED_NAME_PX, MIN_SHAPE_PX, MORE_ROW_PX, MOST_HISTORY_GAP_PX, MOST_PICTURE_PX, NAME_INSET_PX, NAME_RISE_PX,
  NAME_TALL_PX, NAMES_PX, OPEN_PX, OVER_PICTURE_PX, OVER_YIELDS_SCREENS, PASSED_SCREENS, PHONE_PX, PICTURE_NAME_PX, SIDEWAYS_HISTORY_GAP_PX, SIDEWAYS_NAME_PX, SIDEWAYS_NAMES_PX, SIDEWAYS_SHARED_NAME_PX, SIDEWAYS_PX, SPAN_STAGGER, SPAN_YIELDS_SCREENS, STAYS_LONGER, TITLE_PX, UNKNOWN_FADE_PX, WORTH_A_LINE_PX,
} from "./tuning";

export interface Item {
  readonly id: string;
  readonly kind: "own" | "history";
  readonly timing: LineTiming;
  readonly name: string;
  /** The person gave none, and `name` only says what it is. Its own picture says that better, so it is not shown under one. */
  readonly unnamed?: true;
  /** For history: 1 matters most. Without one, an item counts as 3. */
  readonly importance?: number;
}

export interface Room {
  /** The screen's height. The line runs across its middle. */
  readonly height: number;
  /** Px taken at the top by the wordmark, the caption, and what is said under it, and at the bottom by the hint row. Held sideways that row is at the top, and only the phone's own edge counts. */
  readonly top: number;
  readonly bottom: number;
  /** Px at the right that words keep clear of, where the phone's camera can be. Without it, as much as a name keeps. */
  readonly side?: number;
}

export interface Entry extends Words {
  readonly item: Item;
  readonly profile: Profile;
  readonly place: Place | null;
  /** What begins after now stands at the dot, and so does a span still going since nobody knows when. */
  readonly from: Moment;
  readonly to: Moment;
  /** Seconds it had lasted when it was prepared. */
  readonly length: number;
  /** Where its point on the line is: the middle of its time, or that of its first photo. */
  readonly anchor: Moment;
  /** At the same time as this one, so that no zoom parts them: its name stands for these too. */
  readonly also: readonly Item[];
  /** A moment with photos is its picture, at zooms past this. Null when it is not. */
  readonly pictured: number | null;
}

/** Going on since nobody knows when: the dot is all there is of it on the line, and yet it is around one. */
export const isOnlyNow = ({ timing }: Item) => timing.start === "unknown" && timing.end === "ongoing";
/** For how long one is inside it. Where nobody knows, a life. */
export const lasting = ({ item, length }: Pick<Entry, "item" | "length">) => (isOnlyNow(item) ? LEAST_LIFE_YEARS * YEAR_SECONDS : length);

/** The same for the words that count what is hidden. What has only just begun is not missing from a clock. */
export const countsFor = (entry: Pick<Entry, "item" | "length">) => Math.max(entry.item.timing.end === "ongoing" ? LEAST_AGE_SECONDS : 0, lasting(entry));

export interface Prepared {
  /** In time order of their anchors. A moment's lane is how deep it hangs, and a span's is how far over the line it is. */
  readonly own: readonly Entry[];
  /** Everything of them that is a point on the line, in time order. */
  readonly points: readonly Point[];
  /** For each lane of spans, from the nearest, the zooms at which it or one further out is in use. History stands over those. */
  readonly held: readonly (Window | null)[];
  /** From here on out, in seconds a px, all of their spans are one: `life`, from the first of them to the last. Null without any. */
  readonly gathers: number;
  readonly life: { readonly from: Moment; readonly to: Moment } | null;
  /** Only the items that show at some zoom. */
  readonly history: readonly Entry[];
  /** Null when the person has no photos, or the screen no room for them. */
  readonly pictures: Pictures | null;
  readonly digitWidth: number;
  readonly rows: Rows;
}

/** Px from the line to each row, negative above it. A lane's row is where its shape is drawn. */
export interface Rows {
  /** The first is nearest the line, here and in `history`, which begins there too where no span is. */
  readonly own: readonly number[];
  readonly history: readonly number[];
  /** No shape stands further up than this, in px over the line. */
  readonly highest: number;
  /** For all spans as one: between the dates and the first lane. */
  readonly life: number;
  /** The baselines of the names that hang from the line, the nearer first: of the first line of each. */
  readonly names: readonly number[];
  /** How many lines a moment's name can have, wherever it stands, and how many of those depths one with two of them takes. */
  readonly lines: 1 | 2;
  readonly takes: 1 | 2;
  /** The middle of the photos' row, how tall a picture is, and the baseline of the names under them. Null when there is no such row. */
  readonly pictures: { readonly y: number; readonly size: number; readonly name: number } | null;
  /** For the words that say how many more spans there are: a baseline, level with the names in the last lane, or at the foot of the lowest screens, and how far in from the right. */
  readonly more: number;
  readonly moreFromRight: number;
}

function rowsFor({ height, top, bottom, side = 0 }: Room, hasPhotos: boolean): Rows {
  const isSideways = height <= SIDEWAYS_PX;
  const label = labelBaseline(1, height);
  // Upward: the ticks, the ruler's labels, a person's spans, then history. The furthest lane needs room for its name, and not for a whole lane.
  const leastGap = isSideways ? SIDEWAYS_HISTORY_GAP_PX : HISTORY_GAP_PX;
  const over = height / 2 - top - NAME_RISE_PX - NAME_TALL_PX;
  const further = Math.max(0, Math.floor((over + label - leastGap) / LANE_PX));
  const history = 1 + Math.min(further, MAX_HISTORY_LANES - 1);
  const from = Math.min(MOST_HISTORY_GAP_PX, leastGap + Math.max(0, Math.floor(over + label - leastGap - (history - 1) * LANE_PX))) - label;
  const lanes = (count: number) => Array.from({ length: count }, (_, k) => -(from + k * LANE_PX));
  const own = lanes(Math.max(1, Math.min(further, MAX_OWN_LANES)));
  // Downward: the ticks, the names of moments at one depth or two, then photos at the foot, with their names.
  const first = tickReach(1, height) + (isSideways ? SIDEWAYS_NAMES_PX : NAMES_PX);
  const { names, lines, takes, foot, size } = under(first, height / 2 - bottom, isSideways, hasPhotos);
  return {
    own, history: lanes(history), names, lines, takes,
    highest: from + (history - 1) * LANE_PX,
    life: (label - NAME_TALL_PX - from) / 2,
    pictures: hasPhotos && size >= LEAST_PICTURE_PX ? { y: foot - size / 2, size, name: foot + PICTURE_NAME_PX } : null,
    // Where the lane reaches up to the words at the top, they would stand under the way back, and are in the corner at the foot.
    more: isSideways && own[0] - NAME_RISE_PX - NAME_TALL_PX < top - height / 2 ? foot + PICTURE_NAME_PX : own[own.length - 1] - NAME_RISE_PX,
    moreFromRight: Math.max(NAME_INSET_PX, side),
  };
}

/**
 * What is under the line, from the first baseline down to where the guidance begins. Names have two lines where there is room for that, and
 * it goes by the room alone: a long name that is added moves nothing. At best each depth has room for both lines. Where that is too much, one of two lines
 * takes both depths. Held sideways over photos there is one depth, and one line.
 */
function under(first: number, end: number, isSideways: boolean, hasPhotos: boolean): Pick<Rows, "names" | "lines" | "takes"> & { foot: number; size: number } {
  const second = LINE_PX * LARGEST;
  const near = [first, first + DEPTH_PX];
  /** As far apart as there is room for down to `last`, or null where there is none for two lines at both. */
  const farTo = (last: number) => {
    const spare = last - first - DEPTH_PX - 2 * second;
    return spare < 0 ? null : [first, first + DEPTH_PX + second + Math.min(APART_PX, spare)];
  };
  if (!hasPhotos) {
    const far = farTo(end - MORE_ROW_PX);
    return { names: far ?? near, takes: far ? 1 : 2, lines: 2, foot: end - MORE_ROW_PX, size: 0 };
  }
  const foot = end - MORE_ROW_PX - LINE_PX * LARGEST_PICTURE_NAME;
  const roomOver = (last: number) => Math.min(MOST_PICTURE_PX, Math.floor(foot - last - TITLE_PX));
  const far = farTo(foot - TITLE_PX - MOST_PICTURE_PX);
  if (!isSideways && far) return { names: far, lines: 2, takes: 1, foot, size: MOST_PICTURE_PX };
  if (!isSideways && roomOver(near[1]) >= WORTH_A_LINE_PX) return { names: near, lines: 2, takes: 2, foot, size: roomOver(near[1]) };
  const names = isSideways ? [first] : near;
  return { names, lines: 1, takes: 1, foot: end - MORE_ROW_PX, size: Math.min(MOST_PICTURE_PX, Math.floor(end - MORE_ROW_PX - names[names.length - 1] - OVER_PICTURE_PX)) };
}

/** Whether a name with that baseline would read as the title of a picture under it. */
export const isTitle = ({ pictures }: Rows, y: number) => pictures !== null && pictures.y - pictures.size / 2 - y < TITLE_PX;

/** The words for how many more there are are about this many digits wide. */
export const MORE_DIGITS = 11;

/**
 * The widest zoom at which something dated from the Big Bang can be told apart from it, by its seconds
 * after it. What is dated from now has no such limit.
 */
const apartFromBigBang = ({ start }: LineTiming, seconds: number) =>
  start === "unknown" || !isSinceDate(start) || seconds <= 0 ? Infinity : Math.max(EARLIEST_SEC_PER_PX, seconds / HISTORY_FROM_BIG_BANG_PX);

export function prepare(
  items: readonly Item[],
  { zones, now, room, measure, photos = [], justAdded }: {
    zones: Zones; now: Moment; room: Room; measure: Measure;
    /** Of the person's own entries. */
    photos?: readonly Picture[];
    /** The entry they have just added. Where one name has to speak for it and others, it is its own. */
    justAdded?: string;
  },
): Prepared {
  const owners = new Set(items.map(({ id }) => id));
  const theirs = photos.filter(({ entryId }) => owners.has(entryId));
  const rows = rowsFor(room, theirs.length > 0);

  const underPictures = new Set(rows.pictures ? theirs.map(({ entryId }) => entryId) : []);
  const isSideways = room.height <= SIDEWAYS_PX;
  const longest = (id: string) => (isSideways ? SIDEWAYS_NAME_PX : underPictures.has(id) ? MAX_PICTURE_NAME_PX : MAX_NAME_PX);
  /** Spans and history have one line each, over the line. */
  const wordsFor = ({ id, kind, name }: Item, { span }: Profile): Words =>
    (span || kind === "history" ? fit(name, measure, MAX_NAME_PX) : rows.lines > 1 ? wrap(name, measure) : fit(name, measure, longest(id)));
  const draft = (item: Item) => {
    const profile = profileOf(item.timing, zones);
    const begins = profile.stops[0].at;
    // Something dated today may not have begun yet, and stands at the dot.
    const from = earliest(now, begins);
    const to = latest(from, profile.stops[profile.stops.length - 1].at);
    const length = diffSeconds(earliest(now, to), from);
    return {
      item, profile, ...wordsFor(item, profile), begins, from, to, length,
      seen: earliest(now, profile.stops.find((s) => s.alpha >= SEEN)!.at),
      anchor: add(from, length / 2),
      ongoing: item.timing.end === "ongoing",
    };
  };
  type Draft = ReturnType<typeof draft>;
  /** Of the moments that are their pictures. */
  const picturedFrom = new Map<string, number>();
  const byId = (a: Draft, b: Draft) => (a.item.id < b.item.id ? -1 : 1);

  const own = items.filter(({ kind }) => kind === "own").map(draft).sort((a, b) => compare(a.anchor, b.anchor) || byId(a, b));
  const history = items.filter(({ kind }) => kind === "history").map(draft);
  const entry = (d: Draft, place: Place | null): Entry => ({
    item: d.item, profile: d.profile, text: d.text, widths: d.widths, nameWidth: d.nameWidth, place, also: [],
    from: d.begins, to: d.to, length: d.length, anchor: d.anchor, pictured: picturedFrom.get(d.item.id) ?? null,
  });
  const placed = rows.pictures && placePictures(theirs, own.map((d) => entry(d, null)), zones, now);
  for (const { picture: { entryId }, moment, closest } of placed ?? []) {
    if (moment) picturedFrom.set(entryId, Math.min(closest, picturedFrom.get(entryId) ?? Infinity));
  }
  const pictures = placed && rows.pictures && gatherPictures(placed, rows.pictures.size);
  /** A moment with photos has its point where the first of them is. */
  const firstPhotos = new Map<string, NonNullable<typeof placed>[number]>();
  for (const one of placed ?? []) {
    const { entryId, place } = one.picture;
    if (one.moment && !((firstPhotos.get(entryId)?.picture.place ?? Infinity) <= place)) firstPhotos.set(entryId, one);
  }

  /** Further out it is as good as now, and closer in one has gone through it. */
  const limitsOf = (d: Draft): Window => ({
    closest: lasting(d) / (PASSED_SCREENS * PHONE_PX),
    widest: Math.max(LEAST_AGE_SECONDS, lasting(d), diffSeconds(now, d.from)) / FROM_DOT_PX,
  });
  const request = (d: Draft, scale: Window, lanes: number, limits = limitsOf(d)): Request => ({
    from: d.from,
    to: d.to,
    before: d.profile.fadesBefore ? UNKNOWN_FADE_PX : 0,
    after: d.profile.fadesAfter ? UNKNOWN_FADE_PX : 0,
    nameWidth: d.nameWidth,
    nameFrom: d.seen,
    sizes: sizesOf(d.item),
    scale: within(scale, limits),
    limits,
    comesBy: !d.profile.span || d.item.kind === "history" ? 0 : lasting(d) / (INSIDE_SCREENS * PHONE_PX),
    lanes,
  });
  // A person's spans, the longest first, at the zooms where they are seen whole and their name fits. Zoomed out they may take
  // any lane. Closer in, the half further from the line is for what is over in a while, so that something still going does not
  // take it from everything that happens meanwhile. Then those that found nothing, up close. Last, they move to where there is
  // more room, and each stays on as far as it can.
  const life = own.reduce((most, d) => Math.max(most, diffSeconds(now, d.from)), LEAST_LIFE_YEARS * YEAR_SECONDS);
  const widest = life / LIFE_PX;
  /** All of it on half a phone, which is how far out names have to fit. */
  const wholeLife = (widest * LIFE_PX) / (PHONE_PX / 2);
  const isUnnamed = ({ text, item }: Draft) => !text || item.unnamed === true;
  const spans = own.filter((d) => d.profile.span).sort((a, b) => Number(isUnnamed(a)) - Number(isUnnamed(b)) || b.length - a.length || byId(a, b));
  const laneCount = rows.own.length;
  const ownLanes: Lane[] = [];
  const ownPlaces = new Map<Draft, Placed>();
  const placeOwn = (order: Draft[], scale: (d: Draft) => Window, lanes: number, options?: { scaleIn: (scale: Window, lane: number) => Window; needName: boolean }) => {
    const requests = order.map((d) => request(d, scale(d), lanes));
    assignLanes(requests, { needName: false, dot: now, ...options }, ownLanes).forEach((found, i) => {
      if (found) ownPlaces.set(order[i], found);
    });
  };
  const placesOf = (order: Draft[]) => order.flatMap((d) => ownPlaces.get(d) ?? []);
  const anyZoom = () => ({ closest: 0, widest });

  const closeUp = spans.toSorted((a, b) =>
    Number(b.ongoing) - Number(a.ongoing) || a.length - b.length || byId(a, b));
  const nearHalf = Math.ceil(laneCount / 2);
  const seenWhole = (d: Draft) => ({ closest: d.length / PHONE_PX, widest: wholeLife });
  /** Where a span may show in each lane. It wins a lane by `seenWhole`, and holds it a little closer in. The lanes are given up one after the other, so that they are never all between two. */
  const spanIn = (d: Draft) => ({ closest }: Window, lane: number): Window => (
    { closest: closest / (!d.ongoing && lane >= nearHalf ? OVER_YIELDS_SCREENS : SPAN_YIELDS_SCREENS * SPAN_STAGGER ** lane), widest });
  const isNamed = (d: Draft) => Boolean(ownPlaces.get(d)?.name);
  /**
   * Whatever else holds the lanes, each chapter has its name on the line at some zoom. One that found no room for it
   * comes in when one is inside it already, and if need be stays longer, since closer in the longer ones are gone.
   */
  const nameWhilePassing = () => {
    if (spans.every(isNamed)) return;
    for (const longer of STAYS_LONGER) {
      for (const d of closeUp) {
        if (isNamed(d)) continue;
        const old = ownPlaces.get(d);
        if (old) ownLanes[old.lane].remove(old);
        const usual = limitsOf(d);
        const limits = { ...usual, closest: Math.max(usual.closest / longer, Math.min(usual.closest, CLOSEST_LATE)) };
        const [found] = assignLanes([{ ...request(d, anyZoom(), laneCount, limits), comesBy: 0 }], { needName: true, dot: now }, ownLanes);
        if (found) ownPlaces.set(d, found);
        else if (old) ownLanes[old.lane].add(old);
      }
    }
  };
  for (const d of spans) placeOwn([d], seenWhole, laneCount, { scaleIn: spanIn(d), needName: true });
  // At the present one chapter hands over to the next. Where none would stand there in full meanwhile, those that do stay longer, the
  // shortest first, until one has gone through it.
  const going = closeUp.filter((d) => d.ongoing && ownPlaces.has(d));
  for (const d of going.toSorted((x, y) => ownPlaces.get(y)!.shape.closest - ownPlaces.get(x)!.shape.closest)) {
    const from = ownPlaces.get(d)!.shape.closest;
    const meanwhile = from / Math.sqrt(FADE_ZOOM);
    const isThere = (one: Draft) => {
      const { shape, name } = ownPlaces.get(one)!;
      return stays(meanwhile, shape.closest, passesFrom({ closest: shape.closest, widest: (name ?? shape).widest }, lasting(one))) >= HANDS_OVER;
    };
    const there = going.filter((one) => one === d || ownPlaces.get(one)!.shape.widest >= from * FADE_ZOOM);
    for (const one of there) {
      if (there.some(isThere)) break;
      stayWhenClose([ownPlaces.get(one)!], ownLanes);
    }
  }
  placeOwn(closeUp.filter((d) => !ownPlaces.has(d)), anyZoom, nearHalf);
  nameWhilePassing();
  stayWhenClose(placesOf(closeUp).filter((p) => p.lane < nearHalf), ownLanes);

  // Anywhere in the room that is left, where it shows over more of the zooms that matter for it. One
  // that shows until it is no longer than it is thick is fine where it is.
  const matters = (d: Draft) => ({ closest: d.length / (SPAN_YIELDS_SCREENS * PHONE_PX), widest: wholeLife });
  for (const d of spans) {
    const old = ownPlaces.get(d);
    if (old && old.shape.closest <= matters(d).closest && old.shape.widest >= Math.min(wholeLife, d.length / MIN_SHAPE_PX)) continue;
    if (old) ownLanes[old.lane].remove(old);
    ownPlaces.delete(d);
    placeOwn([d], matters, laneCount, { scaleIn: anyZoom, needName: false });
    const moved = ownPlaces.get(d);
    // One that shows at the present stays there.
    if (!old || (moved && !(old.name && !moved.name) && !(d.ongoing && old.shape.closest === 0 && moved.shape.closest > 0))) continue;
    if (moved) ownLanes[moved.lane].remove(moved);
    ownLanes[old.lane].add(old);
    ownPlaces.set(d, old);
  }
  placeOwn(closeUp.filter((d) => !ownPlaces.has(d)), anyZoom, laneCount);
  stayWhenClose(placesOf(closeUp), ownLanes);
  // Past this a span is drawn longer than it is.
  stayWhenFar(placesOf(spans.filter((d) => ownPlaces.has(d) && ownPlaces.get(d)!.shape.widest * MIN_SHAPE_PX < d.length)), ownLanes, widest);

  if (laneCount === 1) handOver(placesOf(spans), now);

  // Then moments, each on a hair from its point: the named before the unnamed, the loosest first, and then the ones that stand most
  // alone. Between those at one time, what was just added, and then by their names.
  const at = (d: Draft) => firstPhotos.get(d.item.id)?.anchor ?? d.anchor;
  const isPictured = (d: Draft) => picturedFrom.has(d.item.id);
  const looseness = (d: Draft) => (d.length > LOOSE_SECONDS ? d.length : 0);
  const moments = own.filter((d) => !d.profile.span && !(isPictured(d) && !d.text)).sort((a, b) => compare(at(a), at(b)) || byId(a, b));
  const placeInTime = new Map(moments.map((d, i) => [d, i]));
  const alone = new Map(moments.map((d, i) => [d, Math.min(
    i > 0 ? diffSeconds(at(d), at(moments[i - 1])) : Infinity,
    i + 1 < moments.length ? diffSeconds(at(moments[i + 1]), at(d)) : Infinity,
  )]));
  const isJustAdded = ({ item }: Draft) => item.id === justAdded;
  const byName = ({ item: { name: a } }: Draft, { item: { name: b } }: Draft) => (a < b ? -1 : a > b ? 1 : 0);
  /** Found no room behind others, and so go first. */
  const urgent = new Set<Draft>();
  const byRank = (a: Draft, b: Draft) => Number(urgent.has(b)) - Number(urgent.has(a)) || Number(isUnnamed(a)) - Number(isUnnamed(b)) || looseness(b) - looseness(a)
    || (alone.get(a) === alone.get(b) ? 0 : alone.get(b)! - alone.get(a)!) || Number(isJustAdded(b)) - Number(isJustAdded(a)) || byName(a, b) || byId(a, b);
  /** Where two lines take both depths, one with others has one line: two things of one time can then still hang one under the other. */
  const sharedOn = isSideways && pictures ? SIDEWAYS_SHARED_NAME_PX : rows.lines === 1 || rows.takes > 1 ? MAX_SHARED_NAME_PX : null;
  /** Those that have one line for the sake of another of their time, where two would take the depth of that one too. */
  let oneLine = new Set<Draft>();
  const textOf = ([d, ...rest]: readonly Draft[]): Words => (rest.length > 0 ? wrapShared(d.item.name, rest.length, measure, sharedOn) : oneLine.has(d) ? fit(d.item.name, measure, longest(d.item.id)) : d);
  const hangAs = (all: readonly Draft[]): Request => {
    const [d] = all;
    const from = picturedFrom.get(d.item.id);
    const apart = pictures?.apart.get(d.item.id);
    const limits = { ...limitsOf(d), closest: looseness(d) > 0 ? d.length / (EVENT_LEAVES_SCREENS * PHONE_PX) : Math.min(...all.map((one) => limitsOf(one).closest)) };
    // Under its picture the name has its place soon after that stands alone, unless the picture fades closer in.
    const closest = from !== undefined && apart && from < limits.closest ? apart / UNDER_PICTURE_ZOOM : 0;
    const { nameWidth, widths } = textOf(all);
    return {
      from: at(d), to: at(d), before: 0, after: 0, nameWidth, takes: widths.length > 1 ? rows.takes : 1, nameFrom: at(d), sizes: sizesOf(d.item), comesBy: 0, lanes: rows.names.length,
      hair: from === undefined ? d.length / OPEN_PX : 0,
      scale: { closest, widest: from !== undefined && d.item.unnamed ? from * FADE_ZOOM : widest }, limits,
    };
  };
  const isOverPictures = rows.names.map((y) => isTitle(rows, y));
  const hangOn = (hooks: Hooks, all: readonly Draft[]) => {
    const [d] = all;
    const request = hangAs(all);
    if (!pictures || !rows.pictures || !isOverPictures.includes(true)) return hooks.hang(request);
    const beside = stacksBeside(pictures, rows.pictures.size, at(d), d.item.id, request.limits.closest);
    // One that finds no room at all beside the pictures, though it went first, hangs over them rather than nowhere.
    return hooks.hang(request, (lane) => (isOverPictures[lane + (request.takes ?? 1) - 1] ? beside : [])) ?? (urgent.has(d) ? hooks.hang(request) : null);
  };
  /** A name, and all that it speaks for, by the one whose name it is. */
  let hangs = new Map<Draft, { all: readonly Draft[]; place: Placed | null; nth: number }>();
  /** One name can only speak for what may have been at its own time. */
  const canShare = (a: Draft, b: Draft) => compare(a.from, b.to) <= 0 && compare(b.from, a.to) <= 0;
  /** What hangs near in time and may be from its own. */
  const hostsOf = (d: Draft, canBe: (host: Draft) => boolean) => {
    const hosts = [...(function* () {
      const i = placeInTime.get(d)!;
      const near = (k: number) => (k >= 0 && k < moments.length ? Math.abs(diffSeconds(at(moments[k]), at(d))) : Infinity);
      // The nearest first, outward both ways. Those further off than both of them are loose have no time in common.
      for (let [low, high, found] = [i - 1, i + 1, 0]; found < MOST_HOSTS; ) {
        const k = near(low) < near(high) ? low-- : high++;
        if (near(k) > (d.length + loosest) / 2 + 1) return;
        const host = hangs.get(moments[k]);
        if (!host?.place || !canBe(moments[k]) || !canShare(moments[k], d)) continue;
        found++;
        yield { host, away: near(k) };
      }
    })()];
    // At one time the last one to have found room, so that what is over it is read as one, and it as the rest.
    return hosts.sort((a, b) => a.away - b.away || b.host.nth - a.host.nth).map(({ host }) => host);
  };
  /** Where a name of two lines takes both depths: room for it in one line, and if need be the one in its way is in one too. So two of one date each have a name. */
  const besideOne = (d: Draft, hooks: Hooks): Placed | null => {
    if (rows.takes === 1) return null;
    oneLine.add(d);
    const alone = hangOn(hooks, [d]);
    if (alone) return alone;
    for (const host of hostsOf(d, (one) => !oneLine.has(one) && one.widths.length > 1)) {
      const [other] = host.all;
      if (host.all.length > 1) continue;
      hooks.take(host.place!);
      oneLine.add(other);
      const again = hangOn(hooks, [other]);
      const place = again && hangOn(hooks, [d]);
      if (place) {
        hangs.set(other, { ...host, place: again });
        return place;
      }
      if (again) hooks.take(again);
      oneLine.delete(other);
      hooks.put(host.place!);
    }
    oneLine.delete(d);
    return null;
  };
  const join = (d: Draft, hooks: Hooks): boolean => {
    for (const host of hostsOf(d, (one) => !isPictured(one))) {
      hooks.take(host.place!);
      const leads = isJustAdded(d) && host.all.every((one) => canShare(one, d));
      const all = leads ? [d, ...host.all] : [...host.all, d];
      const place = hangOn(hooks, all);
      if (place) {
        hangs.delete(host.all[0]);
        hangs.set(all[0], { all, place, nth: host.nth });
        return true;
      }
      hooks.put(host.place!);
    }
    return false;
  };
  const loosest = moments.reduce((most, d) => Math.max(most, d.length), 0);
  for (let pass = 1; ; pass++) {
    const hooks = new Hooks(rows.names.length, now);
    hangs = new Map();
    oneLine = new Set();
    const lost: Draft[] = [];
    for (const d of moments.toSorted(byRank)) {
      const isNowhere = limitsOf(d).widest <= limitsOf(d).closest;
      const place = hangOn(hooks, [d]) ?? (isNowhere ? null : besideOne(d, hooks));
      // One that is its picture can be found by that.
      if (place || isPictured(d) || isNowhere) hangs.set(d, { all: [d], place, nth: hangs.size });
      else if (!join(d, hooks)) lost.push(d);
    }
    if (lost.length === 0 || pass === MOST_PASSES) break;
    for (const d of lost) urgent.add(d);
  }

  // History: what matters most, and between equals the older, because zoomed far out everything
  // recent falls on the same few px.
  const historyOrder = [...history].sort((a, b) =>
    (a.item.importance ?? 3) - (b.item.importance ?? 3) || compare(a.from, b.from) || byId(a, b));
  const historyScale = (d: Draft): Window => ({
    closest: d.length / (PASSED_SCREENS * PHONE_PX),
    widest: Math.min(FURTHEST_SEC_PER_PX, diffSeconds(now, d.from) / FROM_DOT_PX, apartFromBigBang(d.item.timing, diffSeconds(d.anchor, BIG_BANG))),
  });
  const historyPlaces = assignLanes(historyOrder.map((d) => request(d, historyScale(d), rows.history.length, historyScale(d))), { needName: true, dot: now }, []);

  const used = Math.max(1, ...Array.from(ownPlaces.values(), ({ lane }) => lane + 1));
  const entries = own.map((d): Entry => {
    const hanging = hangs.get(d);
    const { text, widths, nameWidth } = hanging ? textOf(hanging.all) : d;
    return { ...entry(d, hanging?.place ?? ownPlaces.get(d) ?? null), text, widths, nameWidth, also: hanging?.all.slice(1).map(({ item }) => item) ?? [], anchor: d.profile.span ? d.anchor : at(d) };
  }).sort((a, b) => compare(a.anchor, b.anchor) || (a.item.id < b.item.id ? -1 : 1));
  // Under its picture a name is written as on its hair.
  const written = new Map(entries.filter(({ pictured }) => pictured !== null).map((one) => [one.item.id, one]));
  const captioned = pictures && oneLine.size > 0 ? { ...pictures, placed: pictures.placed.map((one) => (one.moment ? { ...one, moment: momentOf(written.get(one.picture.entryId)!) } : one)) } : pictures;
  return {
    own: entries,
    points: pointsOf(entries, captioned?.placed ?? []),
    held: heldBy(entries, used, widest),
    gathers: widest,
    life: spans.length === 0 ? null : { from: spans.reduce((least, d) => earliest(least, d.from), now), to: spans.reduce((most, d) => latest(most, earliest(d.to, now)), spans[0].from) },
    pictures: captioned,
    history: historyOrder
      .map((d, i) => entry(d, historyPlaces[i]))
      .filter((e) => e.place !== null),
    digitWidth: measure("0"),
    // No room is kept for lanes that nothing is in, and the words for how many more there are stand level with the last one.
    rows: { ...rows, own: rows.own.slice(0, used), more: rows.more > 0 ? rows.more : rows.own[used - 1] - NAME_RISE_PX },
  };
}

/** By this factor of zoom after its picture stands alone, a moment's name is under it for good. */
const UNDER_PICTURE_ZOOM = 4;
/** What finds no room and no name to share goes first, and all hang again, up to this often in all. Of 1,500 loose dates in three years, two or three are enough. */
const MOST_PASSES = 4;
/** How many names near it in time one without room asks to share. */
const MOST_HOSTS = 4;
