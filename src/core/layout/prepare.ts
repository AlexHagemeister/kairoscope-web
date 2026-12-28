// The slow half: run it when the entries, the time zone, or the screen's height change.

import { BIG_BANG, diffSeconds, isSinceDate, tickReach, type LineTiming, type Moment, type Zones } from "../time";
import { between, isEarly, shift, timeOf, type Time } from "./early";
import { buildTree, type Tree } from "./groups";
import { assignLanes, stayWhenClose, stayWhenFar, type Lane, type Place, type Placed, type Request, type Window } from "./lanes";
import { profileOf, SEEN, type Profile } from "./profile";
import {
  CHAPTERS_YEARS, EARLIEST_SEC_PER_PX, EVENT_LANES, EVENT_LEAVES_SCREENS, EVENT_YIELDS_SCREENS, FADE_ZOOM, GROUP_ROW_PX, GROUP_SPACING_PX, HISTORY_FROM_BIG_BANG_PX, HISTORY_FROM_DOT_PX, HISTORY_LEAVES_SCREENS, LABEL_ROW_PX, LANE_PX,
  LEAST_LIFE_YEARS, LIFE_PX, LOOSE_SECONDS, MAX_HISTORY_LANES, MAX_NAME_PX, MAX_OWN_LANES, MIN_SHAPE_PX, MORE_ROW_PX, OVER_YIELDS_SCREENS, PHONE_PX, SPAN_STAGGER, SPAN_YIELDS_SCREENS,
  UNKNOWN_FADE_PX,
} from "./tuning";

export interface Item {
  readonly id: string;
  readonly kind: "own" | "history";
  readonly timing: LineTiming;
  readonly name: string;
  /** 1 matters most. Without one, an item counts as 3. */
  readonly importance?: number;
  readonly hasPhoto?: boolean;
}

export interface Room {
  /** The screen's height. The line runs across its middle. */
  readonly height: number;
  /** Px taken at the top by the wordmark and caption, and at the bottom by the hint row. */
  readonly top: number;
  readonly bottom: number;
}

/** The width in px of a text as names are drawn. */
export type Measure = (text: string) => number;

export interface Entry {
  readonly item: Item;
  readonly profile: Profile;
  /** The name as drawn, cut short if it is long. */
  readonly text: string;
  readonly nameWidth: number;
  readonly place: Place | null;
  /**
   * Seconds from `Prepared.epoch`. For deciding, never for drawing: too coarse up close in deep time.
   * What begins after now stands at the dot, and so does a span still going since nobody knows when.
   */
  readonly from: number;
  readonly to: number;
  /** Where it counts as standing when it is in a group. */
  readonly anchor: number;
  /** What rounding lost from each of them, early in time. 0 everywhere else. */
  readonly rest: { readonly from: number; readonly to: number; readonly anchor: number };
}

export interface Prepared {
  /** The `now` this was prepared at. */
  readonly epoch: Moment;
  /** In time order of their anchors. */
  readonly own: readonly Entry[];
  readonly ownTimes: readonly Time[];
  readonly tree: Tree;
  /** Only the items that show at some zoom. */
  readonly history: readonly Entry[];
  readonly digitWidth: number;
  readonly rows: Rows;
}

/** Px from the line to each row, negative above it. A lane's row is where its shape is drawn. */
export interface Rows {
  readonly groups: number;
  /** Above the top lane, for the words that say how much more is here. A baseline. */
  readonly more: number;
  readonly own: readonly number[];
  readonly history: readonly number[];
}

const YEAR_SECONDS = 31_556_952;

function rowsFor({ height, top, bottom }: Room): Rows {
  const reach = tickReach(1, height);
  const count = (room: number, most: number) => Math.max(1, Math.min(most, Math.floor(room / LANE_PX)));
  const own = count(height / 2 - top - reach - GROUP_ROW_PX - MORE_ROW_PX, MAX_OWN_LANES);
  const history = count(height / 2 - bottom - reach - LABEL_ROW_PX, MAX_HISTORY_LANES);
  const lane = (k: number) => -(reach + GROUP_ROW_PX + 6 + k * LANE_PX);
  return {
    groups: -(reach + GROUP_ROW_PX / 2),
    more: lane(own) - 4,
    own: Array.from({ length: own }, (_, k) => lane(k)),
    history: Array.from({ length: history }, (_, k) => reach + LABEL_ROW_PX + (k + 1) * LANE_PX - 4),
  };
}

/** Cuts a long name to fit, with "…". */
function fit(name: string, measure: Measure): { text: string; nameWidth: number } {
  const whole = measure(name);
  if (whole <= MAX_NAME_PX) return { text: name, nameWidth: whole };
  // Letters as a person sees them: an emoji made of several parts stays whole.
  const letters = Array.from(new Intl.Segmenter().segment(name), ({ segment }) => segment);
  const cut = (length: number) => `${letters.slice(0, length).join("").trimEnd()}…`;
  let low = 0;
  let high = letters.length;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (measure(cut(middle)) <= MAX_NAME_PX) low = middle;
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
  for (const name of names) fit(name, record);
  return widths;
}

/**
 * The widest zoom at which something dated from the Big Bang can be told apart from it, by its seconds
 * after it. What is dated from now has no such limit.
 */
const apartFromBigBang = ({ start }: LineTiming, seconds: number) =>
  start === "unknown" || !isSinceDate(start) || seconds <= 0 ? Infinity : Math.max(EARLIEST_SEC_PER_PX, seconds / HISTORY_FROM_BIG_BANG_PX);

export function prepare(
  items: readonly Item[],
  { zones, now, room, measure }: { zones: Zones; now: Moment; room: Room; measure: Measure },
): Prepared {
  const rows = rowsFor(room);

  /**
   * Times here are seconds from `origin`, and `dot` is now among them. A person's own count from now,
   * and near the Big Bang keep in `rest` what that rounds away.
   * History counts from the Big Bang: from now, one number that size steps by 64 seconds, and what
   * happened in the first minute would all fall on one instant.
   */
  const draft = (item: Item, origin: Moment) => {
    const since = (at: Moment) => diffSeconds(at, origin);
    const dot = since(now);
    const profile = profileOf(item.timing, zones);
    const first = profile.stops[0].at;
    const last = profile.stops[profile.stops.length - 1].at;
    // Something dated today may not have begun yet, and stands at the dot.
    const from = Math.min(dot, since(first));
    const seen = Math.min(dot, since(profile.stops.find((s) => s.alpha >= SEEN)!.at));
    const ongoing = item.timing.end === "ongoing";
    const to = ongoing ? Infinity : Math.max(from, since(last));
    const rest = {
      from: timeOf(first, origin).rest,
      to: ongoing ? 0 : timeOf(last, origin).rest,
      nameFrom: timeOf(profile.stops.find((s) => s.alpha >= SEEN)!.at, origin).rest,
    };
    const length = Math.min(dot, to) - from + (rest.to - rest.from);
    const middle = isEarly(from) ? shift({ seconds: from, rest: rest.from }, length / 2) : { seconds: (from + Math.min(dot, to)) / 2, rest: 0 };
    return {
      item, profile, ...fit(item.name, measure), from, to, dot,
      begins: since(first),
      seen,
      anchor: middle.seconds,
      middle,
      rest,
      length,
    };
  };
  type Draft = ReturnType<typeof draft>;
  const byId = (a: Draft, b: Draft) => (a.item.id < b.item.id ? -1 : 1);

  const own = items.filter(({ kind }) => kind === "own").map((item) => draft(item, now)).sort((a, b) => between(b.middle, a.middle) || byId(a, b));
  const history = items.filter(({ kind }) => kind === "history").map((item) => draft(item, BIG_BANG));

  const request = (d: Draft, scale: Window, lanes: number): Request => ({
    from: d.from,
    to: d.to,
    before: d.profile.fadesBefore ? UNKNOWN_FADE_PX : 0,
    after: d.profile.fadesAfter ? UNKNOWN_FADE_PX : 0,
    nameWidth: d.nameWidth,
    nameFrom: d.seen,
    rest: d.rest,
    scale,
    lanes,
  });
  // A person's own. First spans, the longest first, at the zooms where they are seen whole and their
  // name fits. Zoomed out they may take any lane. Closer in, the upper half is for what is over in a
  // while, so that something still going does not take it from everything that happens meanwhile, and
  // the top is for events. Then spans that found nothing, up close. Then events, in any lane: the named
  // before the unnamed, the loosest first, and among those the ones that stand most alone. Last, spans
  // move to where events left more room, and each stays on as far as it can.
  const begins = own.reduce((least, d) => Math.min(least, d.from), 0);
  const widest = Math.max(-begins, LEAST_LIFE_YEARS * YEAR_SECONDS) / LIFE_PX;
  /** All of it on half a phone, which is how far out names have to fit. */
  const wholeLife = (widest * LIFE_PX) / (PHONE_PX / 2);
  const alone = new Map(own.map((d, i) => [d, Math.min(
    i > 0 ? between(own[i - 1].middle, d.middle) : Infinity,
    i + 1 < own.length ? between(d.middle, own[i + 1].middle) : Infinity,
  )]));
  const ownOrder = [...own].sort((a, b) =>
    (a.item.importance ?? 3) - (b.item.importance ?? 3)
    || Number(!a.text) - Number(!b.text)
    || b.length - a.length
    || (alone.get(a) === alone.get(b) ? 0 : alone.get(b)! - alone.get(a)!)
    || byId(a, b));
  const ownLanes: Lane[] = [];
  const ownPlaces = new Map<Draft, Placed>();
  const placeOwn = (order: Draft[], scale: (d: Draft) => Window, lanes: number, options?: { scaleIn: (scale: Window, lane: number) => Window; needName: boolean }) => {
    const requests = order.map((d) => request(d, scale(d), lanes));
    assignLanes(requests, { needName: false, ...options }, ownLanes).forEach((found, i) => {
      if (found) ownPlaces.set(order[i], found);
    });
  };
  const placesOf = (order: Draft[]) => order.flatMap((d) => ownPlaces.get(d) ?? []);
  const anyZoom = () => ({ closest: 0, widest });
  /** From where it covers this many screens, outward. */
  const from = (screens: number) => (d: Draft) => ({ closest: d.length / (screens * PHONE_PX), widest });

  const spans = ownOrder.filter((d) => d.profile.span);
  const closeUp = spans.toSorted((a, b) =>
    Number(b.to === Infinity) - Number(a.to === Infinity) || a.length - b.length || byId(a, b));
  const lowerHalf = Math.ceil(rows.own.length / 2);
  const chapters = (CHAPTERS_YEARS * YEAR_SECONDS) / PHONE_PX;
  const seenWhole = (d: Draft) => ({ closest: d.length / PHONE_PX, widest: wholeLife });
  /** Where a span may show in each lane. It wins a lane by `seenWhole`, and holds it a little closer in. */
  const spanIn = (d: Draft) => ({ closest }: Window, lane: number): Window => {
    if (lane < lowerHalf) return { closest: closest / (SPAN_YIELDS_SCREENS * SPAN_STAGGER ** lane), widest };
    if (d.to < Infinity && lane < rows.own.length - EVENT_LANES) return { closest: closest / OVER_YIELDS_SCREENS, widest };
    return { closest: Math.max(chapters * FADE_ZOOM ** (lane - middleOfUpper), closest), widest };
  };
  /** Events hand the upper lanes over one after the other, so that they are never all between the two. */
  const middleOfUpper = (lowerHalf + rows.own.length - 1) / 2;
  const placeSpans = (first: Draft[]) => {
    ownPlaces.clear();
    ownLanes.length = 0;
    placeOwn(first, anyZoom, lowerHalf);
    for (const d of spans) if (!ownPlaces.has(d)) placeOwn([d], seenWhole, rows.own.length, { scaleIn: spanIn(d), needName: true });
    placeOwn(closeUp.filter((d) => !ownPlaces.has(d)), anyZoom, lowerHalf);
    stayWhenClose(placesOf(closeUp).filter((p) => p.lane < lowerHalf), ownLanes);
  };
  placeSpans([]);
  // Rarely, spans that ended hold every lane up close. Something still being lived must show at the present.
  const ongoing = closeUp.filter((d) => d.to === Infinity);
  if (ongoing.length > 0 && !placesOf(ongoing).some((p) => p.shape.closest === 0)) placeSpans([ongoing[0]]);

  const events = ownOrder.filter((d) => !d.profile.span);
  placeOwn(events, from(EVENT_YIELDS_SCREENS), rows.own.length);

  // Anywhere in the room that is left, where it shows over more of the zooms that matter for it. One
  // that shows until a number can stand for it is fine where it is.
  const matters = (d: Draft) => ({ closest: d.length / (SPAN_YIELDS_SCREENS * PHONE_PX), widest: wholeLife });
  for (const d of spans) {
    const old = ownPlaces.get(d);
    if (old && old.shape.closest <= matters(d).closest && old.shape.widest >= Math.min(wholeLife, d.length / GROUP_SPACING_PX)) continue;
    if (old) ownLanes[old.lane].remove(old);
    ownPlaces.delete(d);
    placeOwn([d], matters, rows.own.length, { scaleIn: anyZoom, needName: false });
    const moved = ownPlaces.get(d);
    // One that shows at the present stays there.
    if (!old || (moved && !(d.to === Infinity && old.shape.closest === 0 && moved.shape.closest > 0))) continue;
    if (moved) ownLanes[moved.lane].remove(moved);
    ownLanes[old.lane].add(old);
    ownPlaces.set(d, old);
  }
  placeOwn(closeUp.filter((d) => !ownPlaces.has(d)), anyZoom, rows.own.length);
  stayWhenClose(placesOf(closeUp), ownLanes);
  // Past this a span is drawn longer than it is.
  stayWhenFar(placesOf(spans.filter((d) => ownPlaces.has(d) && ownPlaces.get(d)!.shape.widest * MIN_SHAPE_PX < d.length)), ownLanes, widest);
  // Last of all, events stay a little longer where nothing wanted the lane, and then leave.
  stayWhenClose(placesOf(events.toSorted((a, b) => a.length - b.length || byId(a, b))), ownLanes, (r) => {
    const length = r.to - r.from + (r.rest.to - r.rest.from);
    return length > LOOSE_SECONDS ? length / (EVENT_LEAVES_SCREENS * PHONE_PX) : 0;
  });

  // History: what matters most, and between equals the older, because zoomed far out everything
  // recent falls on the same few px.
  const historyOrder = [...history].sort((a, b) =>
    (a.item.importance ?? 3) - (b.item.importance ?? 3) || a.from - b.from || byId(a, b));
  const historyPlaces = assignLanes(historyOrder.map((d) => request(
    d,
    {
      closest: d.length / (HISTORY_LEAVES_SCREENS * PHONE_PX),
      widest: Math.min((d.dot - d.from) / HISTORY_FROM_DOT_PX, apartFromBigBang(d.item.timing, d.anchor)),
    },
    rows.history.length,
  )), { needName: true, dot: diffSeconds(now, BIG_BANG) }, []);

  const entry = (d: Draft, place: Place | null): Entry => ({
    item: d.item, profile: d.profile, text: d.text, nameWidth: d.nameWidth, place,
    from: d.begins - d.dot, to: d.to - d.dot, anchor: d.anchor - d.dot,
    rest: { from: d.rest.from, to: d.rest.to, anchor: d.middle.rest },
  });
  const ownTimes = own.map((d) => d.middle);
  return {
    epoch: now,
    own: own.map((d) => entry(d, ownPlaces.get(d) ?? null)),
    ownTimes,
    tree: buildTree(ownTimes),
    history: historyOrder
      .map((d, i) => entry(d, historyPlaces[i]))
      .filter((e) => e.place !== null),
    digitWidth: measure("0"),
    rows,
  };
}
