// The slow half: run it when the entries, the time zone, or the screen's height change.

import { diffSeconds, tickReach, type EntryTiming, type Moment, type Zones } from "../time";
import { buildTree, type Tree } from "./groups";
import { assignLanes, type Lane, type Place, type Request, type Window } from "./lanes";
import { profileOf, type Profile } from "./profile";
import {
  EVENT_YIELDS_SCREENS, GROUP_ROW_PX, HISTORY_FROM_DOT_PX, HISTORY_LEAVES_SCREENS, LABEL_ROW_PX, LANE_PX,
  LEAST_LIFE_YEARS, LIFE_PX, MAX_HISTORY_LANES, MAX_NAME_PX, MAX_OWN_LANES, PHONE_PX, SPAN_YIELDS_SCREENS,
  UNKNOWN_FADE_PX,
} from "./tuning";

export interface Item {
  readonly id: string;
  readonly kind: "own" | "history";
  readonly timing: EntryTiming;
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
}

export interface Prepared {
  /** The `now` this was prepared at. */
  readonly epoch: Moment;
  /** In time order of their anchors. */
  readonly own: readonly Entry[];
  readonly ownTimes: readonly number[];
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
  const own = count(height / 2 - top - reach - GROUP_ROW_PX, MAX_OWN_LANES);
  const history = count(height / 2 - bottom - reach - LABEL_ROW_PX, MAX_HISTORY_LANES);
  const lane = (k: number) => -(reach + GROUP_ROW_PX + 6 + k * LANE_PX);
  return {
    groups: -(reach + GROUP_ROW_PX / 2),
    more: lane(own) + 2,
    own: Array.from({ length: own }, (_, k) => lane(k)),
    history: Array.from({ length: history }, (_, k) => reach + LABEL_ROW_PX + (k + 1) * LANE_PX - 4),
  };
}

/** Cuts a long name to fit, with "…". */
function fit(name: string, measure: Measure): { text: string; nameWidth: number } {
  const whole = measure(name);
  if (whole <= MAX_NAME_PX) return { text: name, nameWidth: whole };
  const letters = Array.from(name);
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

export function prepare(
  items: readonly Item[],
  { zones, now, room, measure }: { zones: Zones; now: Moment; room: Room; measure: Measure },
): Prepared {
  const rows = rowsFor(room);
  const since = (at: Moment) => diffSeconds(at, now);

  const drafts = items.map((item) => {
    const profile = profileOf(item.timing, zones);
    const first = profile.stops[0].at;
    const last = profile.stops[profile.stops.length - 1].at;
    // Something dated today may not have begun yet, and stands at the dot.
    const from = Math.min(0, since(first));
    const ongoing = item.timing.end === "ongoing";
    const to = ongoing ? Infinity : Math.max(from, since(last));
    return {
      item, profile, ...fit(item.name, measure), from, to,
      begins: since(first),
      anchor: (from + Math.min(0, to)) / 2,
      length: Math.min(0, to) - from,
    };
  });
  type Draft = (typeof drafts)[number];
  const byId = (a: Draft, b: Draft) => (a.item.id < b.item.id ? -1 : 1);

  const own = drafts.filter((d) => d.item.kind === "own").sort((a, b) => a.anchor - b.anchor || byId(a, b));
  const history = drafts.filter((d) => d.item.kind === "history");

  const request = (d: Draft, scale: Window, lanes: number): Request => ({
    from: d.from,
    to: d.to,
    before: d.profile.fadesBefore ? UNKNOWN_FADE_PX : 0,
    after: d.profile.fadesAfter ? UNKNOWN_FADE_PX : 0,
    nameWidth: d.nameWidth,
    scale,
    lanes,
  });
  const place = (order: Draft[], requests: Request[], options: Parameters<typeof assignLanes>[1], lanes: Lane[]) => {
    const places = assignLanes(requests, options, lanes);
    return new Map(order.map((draft, i) => [draft, places[i]]));
  };

  // A person's own: spans first, the longest nearest the line, in the lower half of the lanes. Then
  // events, the loosest first, and among those the ones that stand most alone. Events may use any
  // lane, but never push a span out of one.
  const begins = own.reduce((least, d) => Math.min(least, d.from), 0);
  const widest = Math.max(-begins, LEAST_LIFE_YEARS * YEAR_SECONDS) / LIFE_PX;
  const alone = new Map(own.map((d, i) => [d, Math.min(
    d.anchor - (own[i - 1]?.anchor ?? -Infinity),
    (own[i + 1]?.anchor ?? Infinity) - d.anchor,
  )]));
  const ownOrder = [...own].sort((a, b) =>
    (a.item.importance ?? 3) - (b.item.importance ?? 3)
    || b.length - a.length
    || (alone.get(a) === alone.get(b) ? 0 : alone.get(b)! - alone.get(a)!)
    || byId(a, b));
  const ownLanes: Lane[] = [];
  const placeOwn = (order: Draft[], yieldsScreens: number, lanes: number) => place(
    order,
    order.map((d) => request(d, { closest: d.length / (yieldsScreens * PHONE_PX), widest }, lanes)),
    { needName: false, stayWhenClose: true },
    ownLanes,
  );
  const spanLanes = Math.max(1, Math.ceil(rows.own.length / 2));
  const ownPlaces = new Map([
    ...placeOwn(ownOrder.filter((d) => d.profile.span), SPAN_YIELDS_SCREENS, spanLanes),
    ...placeOwn(ownOrder.filter((d) => !d.profile.span), EVENT_YIELDS_SCREENS, rows.own.length),
  ]);

  // History: what matters most, and between equals the older, because zoomed far out everything
  // recent falls on the same few px.
  const historyOrder = [...history].sort((a, b) =>
    (a.item.importance ?? 3) - (b.item.importance ?? 3) || a.from - b.from || byId(a, b));
  const historyPlaces = place(historyOrder, historyOrder.map((d) => request(
    d,
    { closest: d.length / (HISTORY_LEAVES_SCREENS * PHONE_PX), widest: -d.from / HISTORY_FROM_DOT_PX },
    rows.history.length,
  )), { needName: true, stayWhenClose: false }, []);

  const entry = (d: Draft, place: Place | null): Entry => ({
    item: d.item, profile: d.profile, text: d.text, nameWidth: d.nameWidth, place, from: d.begins, to: d.to, anchor: d.anchor,
  });
  const ownTimes = own.map((d) => d.anchor);
  return {
    epoch: now,
    own: own.map((d) => entry(d, ownPlaces.get(d) ?? null)),
    ownTimes,
    tree: buildTree(ownTimes),
    history: history
      .map((d) => entry(d, historyPlaces.get(d) ?? null))
      .filter((e) => e.place !== null),
    digitWidth: measure("0"),
    rows,
  };
}
