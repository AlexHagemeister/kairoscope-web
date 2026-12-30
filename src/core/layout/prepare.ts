// The slow half: run it when the entries, the time zone, or the screen's height change.

import { add, BIG_BANG, compare, diffSeconds, earliest, isSinceDate, labelBaseline, latest, tickReach, YEAR_SECONDS, type LineTiming, type Moment, type Zones } from "../time";
import { buildTree, type Tree } from "./groups";
import { gatherPictures, placePictures, type Picture, type Pictures } from "./pictures";
import { assignLanes, stayWhenClose, stayWhenFar, within, type Lane, type Place, type Placed, type Request, type Window } from "./lanes";
import { profileOf, SEEN, type Profile } from "./profile";
import { mostOf } from "./size";
import {
  CHAPTERS_YEARS, EARLIEST_SEC_PER_PX, EVENT_LANES, EVENT_LEAVES_SCREENS, EVENT_YIELDS_SCREENS, FADE_ZOOM, FINGER_PX, FURTHEST_SEC_PER_PX, GROUP_GAP_PX, GROUP_ROW_PX, GROUP_SPACING_PX, HISTORY_GAP_PX, HISTORY_FROM_BIG_BANG_PX, FROM_DOT_PX, INSIDE_SCREENS, PASSED_SCREENS, LANE_PX,
  LEAST_AGE_SECONDS, LEAST_LIFE_YEARS, LEAST_PICTURE_PX, LIFE_PX, LOOSE_SECONDS, MAX_HISTORY_LANES, MAX_NAME_PX, MAX_OWN_LANES, MAX_PICTURE_NAME_PX, MIN_SHAPE_PX, MORE_ROW_PX, MOST_GROUP_GAP_PX, MOST_HISTORY_GAP_PX, MOST_PICTURE_PX, NAME_INSET_PX, NAME_RISE_PX, NAME_TALL_PX, PICTURE_NAME_PX, NAME_OVER_PICTURE_PX, FEW_ENTRIES, MANY_ENTRIES, KEEPS_NAMED, SPARED_PICTURE_PX, UNDER_LANE_PX, CLOSEST_PICTURED, SIDEWAYS_GAP_PX, SIDEWAYS_HISTORY_GAP_PX, SIDEWAYS_PX, PICTURE_ROW_PX, OVER_YIELDS_SCREENS, PHONE_PX, RING_PX, SPAN_STAGGER, SPAN_YIELDS_SCREENS, STAYS_LONGER, CLOSEST_LATE, LATE_LANES,
  UNKNOWN_FADE_PX,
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
  /** Px taken at the top by the wordmark, the caption, and what is said under it, and at the bottom by the hint row and the buttons beside it. Held sideways that row is at the top, and only the phone's own edge counts. */
  readonly top: number;
  readonly bottom: number;
  /** How far in from either edge the buttons in the bottom corners reach. */
  readonly corner: number;
  /** How far up from the bottom edge a finger finds them. */
  readonly cornerRise: number;
}

/** The width in px of a text as names are drawn. */
export type Measure = (text: string) => number;

export interface Entry {
  readonly item: Item;
  readonly profile: Profile;
  /** The name as drawn, cut short if it is long. */
  readonly text: string;
  /** At a size of 1. */
  readonly nameWidth: number;
  readonly place: Place | null;
  /** What begins after now stands at the dot, and so does a span still going since nobody knows when. */
  readonly from: Moment;
  readonly to: Moment;
  /** Seconds it had lasted when it was prepared. */
  readonly length: number;
  /** Where it counts as standing when it is in a group. */
  readonly anchor: Moment;
  /** A moment with photos is its picture, at zooms past this. Null when it is not. */
  readonly pictured: number | null;
}

/** Going on since nobody knows when: the dot is all there is of it on the line, and yet it is around one. */
export const isOnlyNow = ({ timing }: Item) => timing.start === "unknown" && timing.end === "ongoing";
/** For how long one is inside it. Where nobody knows, a life. */
export const lasting = ({ item, length }: Pick<Entry, "item" | "length">) => (isOnlyNow(item) ? LEAST_LIFE_YEARS * YEAR_SECONDS : length);

/** A moment that is its picture is not in any number: where that has faded it is too wide to be, and so in a lane or in `more`. */
export const canBeCounted = ({ pictured }: Entry) => pictured === null;

export interface Prepared {
  /** In time order of their anchors. */
  readonly own: readonly Entry[];
  /** Those of them that a number can count, and how those gather. A number stands in the middle of these, so what is never in one must not be among them. */
  readonly counted: readonly Entry[];
  readonly tree: Tree;
  /** Only the items that show at some zoom. */
  readonly history: readonly Entry[];
  /** Null when the person has no photos, or the screen no room for them. */
  readonly pictures: Pictures | null;
  readonly digitWidth: number;
  readonly rows: Rows;
}

/** How far in from the screen's sides a row begins and ends. 0 for one that runs from edge to edge, and more for one that is as low as the buttons in the corners. */
export interface Inset {
  readonly left: number;
  readonly right: number;
}

/** Px from the line to each row, negative above it. A lane's row is where its shape is drawn. */
export interface Rows {
  /** The first is nearest the line, here and in `own`. On a short screen the only lane of history can reach up to what is at the top, and its names make way there (`clearOf`). */
  readonly history: readonly number[];
  readonly groups: number;
  /**
   * The middle of the photos' row, how tall a picture is, and the baseline of the names: under the pictures, or held sideways over them, in the
   * row of the numbers. `inset` is how far in the row ends, where it is as low as the buttons in the corners. Null when there is no such row.
   */
  readonly pictures: { readonly y: number; readonly size: number; readonly name: number; readonly inset: Inset } | null;
  readonly own: readonly number[];
  /** For the words that say how much more is here: below the last lane, or with photos level with its names. A baseline. */
  readonly more: number;
  /** Where those words begin. Clear of the button in the corner, where a finger meant for them could find that. */
  readonly moreLeft: number;
  /** Level with the last lane they stand at the right, this far in from the edge, and give no name: beside a line they would read as its name. Null when they do not. */
  readonly moreFromRight: number | null;
  /** Of the row with the numbers, and of each of a person's lanes. */
  readonly insets: { readonly groups: Inset; readonly own: readonly Inset[] };
}

const EDGE_TO_EDGE: Inset = { left: 0, right: 0 };

/** What a person's entries turned out to need: so many lanes, and a row for numbers. */
interface Needs {
  readonly lanes: number;
  readonly numbers: boolean;
}

/** Without `needs`, with as many lanes as there is room for. */
function rowsFor({ height, top, bottom, corner, cornerRise }: Room, hasPhotos: boolean, needs?: Needs): Rows {
  const reach = tickReach(1, height);
  const count = (room: number, most: number, fewest = 1) => Math.max(fewest, Math.min(most, Math.floor(room / LANE_PX)));
  const isSideways = height <= SIDEWAYS_PX;
  const leastGap = isSideways ? SIDEWAYS_HISTORY_GAP_PX : HISTORY_GAP_PX;
  // Upward: the ticks, the ruler's labels, then history. Downward: the ticks, the numbers, a person's lanes, then `more`, or photos and
  // the names of moments. Held sideways those names have no row of their own: they and the numbers share one, between the lane and the photos.
  const above = height / 2 - top + labelBaseline(1, height) - leastGap;
  // The furthest lane needs room for its name, and not for a whole lane.
  const furthest = NAME_RISE_PX + NAME_TALL_PX;
  const history = 1 + count(above - furthest, MAX_HISTORY_LANES - 1, 0);
  const historyGap = Math.min(MOST_HISTORY_GAP_PX, leastGap + Math.max(0, Math.floor(above - furthest - (history - 1) * LANE_PX)));
  const historyFrom = historyGap - labelBaseline(1, height);
  const gap = isSideways ? SIDEWAYS_GAP_PX : GROUP_GAP_PX;
  const below = height / 2 - bottom - (isSideways ? 0 : MORE_ROW_PX) - reach - gap - GROUP_ROW_PX;
  const pictured = hasPhotos && below >= LEAST_PICTURE_PX + (isSideways ? PICTURE_ROW_PX : UNDER_LANE_PX) + LANE_PX;
  const fits = pictured && isSideways ? 1 : count(pictured ? Math.max(below / 2, below - SPARED_PICTURE_PX - UNDER_LANE_PX) : below, MAX_OWN_LANES);
  const own = pictured && needs ? needs.lanes : fits;
  /** Over the pictures. Held sideways the numbers are between them and the lane. */
  const over = isSideways || own === 0 ? PICTURE_ROW_PX : UNDER_LANE_PX;
  const numbersRow = pictured && !isSideways && needs?.numbers === false ? 0 : GROUP_ROW_PX;
  // What is too little for a lane goes to the pictures, and then to the gap under the ticks.
  const spare = Math.max(0, Math.floor(below + GROUP_ROW_PX - numbersRow - own * LANE_PX));
  const size = pictured ? Math.min(MOST_PICTURE_PX, spare - over) : 0;
  const from = reach + Math.min(MOST_GROUP_GAP_PX, gap + spare - (pictured ? size + over : 0));
  const isShared = pictured && isSideways;
  const ownFrom = isShared ? from : from + numbersRow;
  const ownTo = ownFrom + own * LANE_PX;
  const groupsFrom = isShared ? ownTo : from;
  const picturesFrom = ownTo + (isShared ? GROUP_ROW_PX : 0) + over;
  // One that only shows closer in than any photo has the photos' place there.
  const lanes = Array.from({ length: Math.max(1, own) }, (_, k) => ownFrom + (k + 1) * LANE_PX - 4);
  const isBeside = isSideways || pictured;
  const more = isBeside ? lanes[lanes.length - 1] - NAME_RISE_PX : ownTo + 16;
  // Counted from the foot of its letters.
  const isByCorner = height / 2 - (more + 4) - FINGER_PX < cornerRise;
  /** Of a row whose lowest px is this far below the line. */
  const insetOf = (foot: number): Inset => (isSideways && height / 2 - foot < cornerRise ? { left: corner, right: corner } : EDGE_TO_EDGE);
  return {
    history: Array.from({ length: history }, (_, k) => -(historyFrom + k * LANE_PX)),
    groups: groupsFrom + RING_PX / 2,
    pictures: pictured ? {
      y: picturesFrom + size / 2, size, inset: insetOf(picturesFrom + size),
      name: isShared ? groupsFrom + NAME_OVER_PICTURE_PX : picturesFrom + size + PICTURE_NAME_PX,
    } : null,
    own: lanes,
    more,
    moreLeft: isByCorner ? Math.max(corner, NAME_INSET_PX) : NAME_INSET_PX,
    moreFromRight: isSideways ? Math.max(corner, NAME_INSET_PX) : pictured ? NAME_INSET_PX : null,
    insets: {
      groups: insetOf(groupsFrom + GROUP_ROW_PX),
      own: lanes.map((lane) => insetOf(lane + 4)),
    },
  };
}

/** The words for how many more there are are about this many digits wide. */
export const MORE_DIGITS = 11;

/** Cuts a long name to fit, with "…". */
function fit(name: string, measure: Measure, most: number): { text: string; nameWidth: number } {
  const whole = measure(name);
  if (whole <= most) return { text: name, nameWidth: whole };
  // Letters as a person sees them: an emoji made of several parts stays whole.
  const letters = Array.from(new Intl.Segmenter().segment(name), ({ segment }) => segment);
  const cut = (length: number) => `${letters.slice(0, length).join("").trimEnd()}…`;
  let low = 0;
  let high = letters.length;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (measure(cut(middle)) <= most) low = middle;
    else high = middle;
  }
  return { text: cut(low), nameWidth: measure(cut(low)) };
}

/**
 * Every width `prepare` will ask `measure` for. With these it can run where there is no screen to
 * measure on.
 */
export function widthsOf(names: Iterable<string>, measure: Measure): Map<string, number> {
  const widths = new Map([["0", measure("0")]]);
  const record: Measure = (text) => {
    const width = widths.get(text) ?? measure(text);
    widths.set(text, width);
    return width;
  };
  for (const name of names) {
    fit(name, record, MAX_NAME_PX);
    fit(name, record, MAX_PICTURE_NAME_PX);
  }
  return widths;
}

/**
 * The widest zoom at which something dated from the Big Bang can be told apart from it, by its seconds
 * after it. What is dated from now has no such limit.
 */
const apartFromBigBang = ({ start }: LineTiming, seconds: number) =>
  start === "unknown" || !isSinceDate(start) || seconds <= 0 ? Infinity : Math.max(EARLIEST_SEC_PER_PX, seconds / HISTORY_FROM_BIG_BANG_PX);

/**
 * With photos, only as many lanes as these entries make use of, so that no hole is left over the photos of someone with few.
 * Each lane is worth it that lets names be there over more of the zooms. It is decided here, once for all zooms, so the photos never move under a finger.
 */
function fewestLanes<D>(placeAll: (lanes: number) => ReadonlyMap<D, Placed>, { pictures, own: { length: most } }: Rows, count: number, numbers: boolean): { ownPlaces: ReadonlyMap<D, Placed>; needs: Needs } {
  const all = placeAll(most);
  if (!pictures) return { ownPlaces: all, needs: { lanes: most, numbers } };
  /** For how much zooming there are names, all of them together. */
  const named = (places: ReadonlyMap<D, Placed>) => [...places.values()].reduce((sum, { name }) => sum + (name ? Math.max(0, Math.log(name.widest / Math.max(name.closest, CLOSEST_PICTURED))) : 0), 0);
  let ownPlaces = all;
  const keeps = KEEPS_NAMED + (1 - KEEPS_NAMED) * Math.max(0, (count - FEW_ENTRIES) / (MANY_ENTRIES - FEW_ENTRIES));
  if (keeps < 1) {
    for (let lanes = 1; lanes < most; lanes++) {
      const fewer = placeAll(lanes);
      if (fewer.size < all.size || named(fewer) < keeps * named(all)) continue;
      ownPlaces = fewer;
      break;
    }
  }
  const lanes = [...ownPlaces.values()].reduce((last, { lane, shape }) => (shape.widest > CLOSEST_PICTURED ? Math.max(last, lane + 1) : last), 0);
  // What shows closer in than any photo can be further down too, and then its lane is one like the others.
  const deepest = [...ownPlaces.values()].reduce((last, { lane }) => Math.max(last, lane + 1), 0);
  return { ownPlaces, needs: { lanes: deepest > Math.max(1, lanes) ? deepest : lanes, numbers } };
}

export function prepare(
  items: readonly Item[],
  { zones, now, room, measure, photos = [] }: {
    zones: Zones; now: Moment; room: Room; measure: Measure;
    /** Of the person's own entries. */
    photos?: readonly Picture[];
  },
): Prepared {
  const owners = new Set(items.map(({ id }) => id));
  const theirs = photos.filter(({ entryId }) => owners.has(entryId));
  const roomy = rowsFor(room, theirs.length > 0);

  const underPictures = new Set(roomy.pictures ? theirs.map(({ entryId }) => entryId) : []);
  const draft = (item: Item) => {
    const profile = profileOf(item.timing, zones);
    const begins = profile.stops[0].at;
    // Something dated today may not have begun yet, and stands at the dot.
    const from = earliest(now, begins);
    const to = latest(from, profile.stops[profile.stops.length - 1].at);
    const length = diffSeconds(earliest(now, to), from);
    return {
      item, profile, ...fit(item.name, measure, !profile.span && underPictures.has(item.id) ? MAX_PICTURE_NAME_PX : MAX_NAME_PX), begins, from, to, length,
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
    item: d.item, profile: d.profile, text: d.text, nameWidth: d.nameWidth, place,
    from: d.begins, to: d.to, length: d.length, anchor: d.anchor, pictured: picturedFrom.get(d.item.id) ?? null,
  });
  const placed = roomy.pictures && placePictures(theirs, own.map((d) => entry(d, null)), zones, now);
  for (const { picture: { entryId }, moment, closest } of placed ?? []) {
    if (moment) picturedFrom.set(entryId, Math.min(closest, picturedFrom.get(entryId) ?? Infinity));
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
    most: mostOf(d.item),
    scale: within(scale, limits),
    limits,
    comesBy: !d.profile.span || d.item.kind === "history" ? 0 : lasting(d) / (INSIDE_SCREENS * PHONE_PX),
    lanes,
  });
  // A person's own. First spans, the longest first, at the zooms where they are seen whole and their
  // name fits. Zoomed out they may take any lane. Closer in, the half further from the line is for what is over in a
  // while, so that something still going does not take it from everything that happens meanwhile, and
  // the last lane is for events. Then spans that found nothing, up close. Then events, in any lane: the named
  // before the unnamed, the loosest first, and among those the ones that stand most alone. Last, spans
  // move to where events left more room, and each stays on as far as it can.
  const life = own.reduce((most, d) => Math.max(most, diffSeconds(now, d.from)), LEAST_LIFE_YEARS * YEAR_SECONDS);
  const widest = life / LIFE_PX;
  /** All of it on half a phone, which is how far out names have to fit. */
  const wholeLife = (widest * LIFE_PX) / (PHONE_PX / 2);
  const alone = new Map(own.map((d, i) => [d, Math.min(
    i > 0 ? diffSeconds(d.anchor, own[i - 1].anchor) : Infinity,
    i + 1 < own.length ? diffSeconds(own[i + 1].anchor, d.anchor) : Infinity,
  )]));
  const isUnnamed = ({ text, item }: Draft) => !text || item.unnamed === true;
  const ownOrder = [...own].sort((a, b) =>
    Number(isUnnamed(a)) - Number(isUnnamed(b))
    || b.length - a.length
    || (alone.get(a) === alone.get(b) ? 0 : alone.get(b)! - alone.get(a)!)
    || byId(a, b));
  /** Where each is, with so many lanes. */
  const placeAll = (laneCount: number): ReadonlyMap<Draft, Placed> => {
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
    /** From where it covers this many screens, outward. */
    const from = (screens: number) => (d: Draft) => ({ closest: d.length / (screens * PHONE_PX), widest });

    const spans = ownOrder.filter((d) => d.profile.span);
    const closeUp = spans.toSorted((a, b) =>
      Number(b.ongoing) - Number(a.ongoing) || a.length - b.length || byId(a, b));
    const nearHalf = Math.ceil(laneCount / 2);
    const chapters = (CHAPTERS_YEARS * YEAR_SECONDS) / PHONE_PX;
    const seenWhole = (d: Draft) => ({ closest: d.length / PHONE_PX, widest: wholeLife });
    /** Where a span may show in each lane. It wins a lane by `seenWhole`, and holds it a little closer in. */
    const spanIn = (d: Draft) => ({ closest }: Window, lane: number): Window => {
      if (lane < nearHalf) return { closest: closest / (SPAN_YIELDS_SCREENS * SPAN_STAGGER ** lane), widest };
      if (!d.ongoing && lane < laneCount - EVENT_LANES) return { closest: closest / OVER_YIELDS_SCREENS, widest };
      return { closest: Math.max(chapters * FADE_ZOOM ** (lane - middleOfFar), closest), widest };
    };
    /** Events hand the further lanes over one after the other, so that they are never all between the two. */
    const middleOfFar = (nearHalf + laneCount - 1) / 2;
    const isPictured = (d: Draft) => picturedFrom.has(d.item.id);
    const events = ownOrder.filter((d) => !d.profile.span && !isPictured(d));
    const isNamed = (d: Draft) => Boolean(ownPlaces.get(d)?.name);
    /**
     * Whatever else holds the lanes, each chapter has its name on the line at some zoom. One that found no room for it
     * comes in when one is inside it already, and if need be stays longer, since closer in the longer ones are gone. Loose
     * moments go first: they leave at two screens wide, and have nowhere else.
     */
    const nameWhilePassing = () => {
      if (spans.every(isNamed)) return;
      placeOwn(events.filter((d) => d.length > LOOSE_SECONDS), from(EVENT_YIELDS_SCREENS), laneCount);
      for (const lanes of [Math.min(LATE_LANES, laneCount), laneCount]) for (const longer of STAYS_LONGER) {
        for (const d of closeUp) {
          if (isNamed(d)) continue;
          const old = ownPlaces.get(d);
          if (old) ownLanes[old.lane].remove(old);
          const usual = limitsOf(d);
          const limits = { ...usual, closest: Math.max(usual.closest / longer, Math.min(usual.closest, CLOSEST_LATE)) };
          const [found] = assignLanes([{ ...request(d, anyZoom(), lanes, limits), comesBy: 0 }], { needName: true, dot: now }, ownLanes);
          if (found) ownPlaces.set(d, found);
          else if (old) ownLanes[old.lane].add(old);
        }
      }
    };
    for (const d of spans) placeOwn([d], seenWhole, laneCount, { scaleIn: spanIn(d), needName: true });
    placeOwn(closeUp.filter((d) => !ownPlaces.has(d)), anyZoom, nearHalf);
    nameWhilePassing();
    stayWhenClose(placesOf(closeUp).filter((p) => p.lane < nearHalf), ownLanes);

    placeOwn(events.filter((d) => !ownPlaces.has(d)), from(EVENT_YIELDS_SCREENS), laneCount);
    // What is its picture needs a lane only where that has faded, and there only if it is dated to the day. It comes as the picture goes.
    const bare = ownOrder.filter((d) => isPictured(d) && d.length <= LOOSE_SECONDS);
    placeOwn(bare, (d) => ({ closest: 0, widest: picturedFrom.get(d.item.id)! * FADE_ZOOM }), laneCount);

    // Anywhere in the room that is left, where it shows over more of the zooms that matter for it. One
    // that shows until a number can stand for it is fine where it is.
    const matters = (d: Draft) => ({ closest: d.length / (SPAN_YIELDS_SCREENS * PHONE_PX), widest: wholeLife });
    for (const d of spans) {
      const old = ownPlaces.get(d);
      if (old && old.shape.closest <= matters(d).closest && old.shape.widest >= Math.min(wholeLife, d.length / GROUP_SPACING_PX)) continue;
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
    // Last of all, events stay a little longer where nothing wanted the lane, and then leave.
    stayWhenClose(placesOf(events.toSorted((a, b) => a.length - b.length || byId(a, b))), ownLanes, (r) => {
      const length = diffSeconds(r.to, r.from);
      return length > LOOSE_SECONDS ? length / (EVENT_LEAVES_SCREENS * PHONE_PX) : 0;
    });
    return ownPlaces;
    };
  const { ownPlaces, needs } = fewestLanes(placeAll, roomy, own.length, own.some((d) => !picturedFrom.has(d.item.id)));
  const rows = rowsFor(room, theirs.length > 0, needs);

  // History: what matters most, and between equals the older, because zoomed far out everything
  // recent falls on the same few px.
  const historyOrder = [...history].sort((a, b) =>
    (a.item.importance ?? 3) - (b.item.importance ?? 3) || compare(a.from, b.from) || byId(a, b));
  const historyScale = (d: Draft): Window => ({
    closest: d.length / (PASSED_SCREENS * PHONE_PX),
    widest: Math.min(FURTHEST_SEC_PER_PX, diffSeconds(now, d.from) / FROM_DOT_PX, apartFromBigBang(d.item.timing, diffSeconds(d.anchor, BIG_BANG))),
  });
  const historyPlaces = assignLanes(historyOrder.map((d) => request(d, historyScale(d), rows.history.length, historyScale(d))), { needName: true, dot: now }, []);

  const entries = own.map((d) => entry(d, ownPlaces.get(d) ?? null));
  const counted = entries.filter(canBeCounted);
  return {
    own: entries,
    counted,
    tree: buildTree(counted, GROUP_SPACING_PX),
    pictures: placed && rows.pictures && gatherPictures(placed, rows.pictures.size),
    history: historyOrder
      .map((d, i) => entry(d, historyPlaces[i]))
      .filter((e) => e.place !== null),
    digitWidth: measure("0"),
    rows,
  };
}
