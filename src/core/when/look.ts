// Where to look so that a date can be seen on the line, or null when it can be already. A line that
// moves with every answer is hard to follow, so it moves only when it must.

import { add, compare, diffSeconds, extent, hasPlace, isNearBigBang, moment, spanReach, YEAR_SECONDS, type EntryTiming, type LineTiming, type Moment, type View, type Zones } from "../time";
import { gazeOver, HOME, viewOf, xOf, type Gaze } from "../view";

/** Seen well enough: at least this wide, and at most this share of the screen. */
const LEAST_PX = 10;
const MOST_SHARE = 0.9;
/** How much of the screen it takes after a move. A single date leaves more of what is around it. */
const DATE_SHARE = 0.3;
const STRETCH_SHARE = 0.6;
/** Nothing is looked at more closely than this many seconds across the screen. */
const CLOSEST_SECONDS = 600;
/** From either edge of the screen. */
const EDGE_PX = 16;

/** What is going on since nobody knows when is shown from this far back. Much closer in one has gone through it (core/layout). */
const SINCE_SECONDS = 12 * YEAR_SECONDS;

/** Something that just happened stands this far from the dot, so that it is seen beside it. */
const FROM_DOT_PX = 120;
const JUST_SECONDS = 600;
/** At least this long a time lies between the two, however new it is: closer in, one is inside of its minute, and a photo from it is gone. */
const LEAST_JUST_SECONDS = 20;
const MINUTE_SECONDS = 60;

/**
 * Where to look once it is on the line. Something from the last minutes would be out of sight at the
 * zoom the line opens at, so the line draws back a little, and the present stays where it is.
 */
export function lookAtPlaced(timing: EntryTiming, view: View, zones: Zones, now: Moment): Gaze | null {
  const { start, end } = timing;
  if (end === null && start !== "unknown" && Math.abs(xOf(now, view) - view.width / 2) < 1) {
    const { from, softFrom } = extent(start, zones, now);
    if (diffSeconds(now, from) < JUST_SECONDS) {
      // All of a loose one. Closer in one is inside it, and it is faint.
      const secPerPx = Math.max(LEAST_JUST_SECONDS, diffSeconds(now, softFrom)) / FROM_DOT_PX;
      return secPerPx > view.secPerPx ? { ...HOME, secPerPx } : null;
    }
  }
  return lookAtShown(timing, view, zones, now);
}
/**
 * The same once the line held still for it while it was added. `rested` are the times the line stopped at by itself: where
 * the present was, or what was added. If one is still in the middle, they are at the present again, exactly: a second off is nothing from far out,
 * and closer in the dot would be gone.
 */
export function lookAtPut(timing: EntryTiming, view: View, zones: Zones, now: Moment, rested: readonly Moment[]): Gaze | null {
  if (!rested.some((at) => Math.abs(xOf(at, view) - view.width / 2) < 1)) return lookAtPlaced(timing, view, zones, now);
  const home = { ...HOME, secPerPx: view.secPerPx };
  return lookAtPlaced(timing, viewOf(home, now, view.width), zones, now) ?? home;
}

/**
 * Where something stands that is being added just now: at the very time it was begun, which is known, though what is
 * kept is only the minute. When the date is a later one that is still going or has only just gone, as for a photo
 * taken meanwhile, it stands at the last of that. Null for any other date, which shows as loosely as it was given.
 */
export function pinOf({ start, end }: EntryTiming, began: Moment, zones: Zones, now: Moment): Moment | null {
  if (end !== null || !hasPlace({ start, end })) return null;
  const { from, to } = spanReach(start, "unknown", zones, now);
  if (diffSeconds(to, from) > MINUTE_SECONDS) return null;
  if (compare(began, from) >= 0 && compare(began, to) <= 0) return began;
  return compare(from, began) > 0 && diffSeconds(now, to) < MINUTE_SECONDS ? to : null;
}
/** The zoom stays, and the line moves only when the pin cannot be seen. */
export function lookAtPin(pin: Moment, view: View, now: Moment): Gaze | null {
  const x = xOf(pin, view);
  return x >= EDGE_PX && x <= view.width - EDGE_PX ? null : { offset: moment(pin.day - now.day, pin.sec - now.sec), secPerPx: view.secPerPx };
}

/** Where to look so that something that is on the line shows there. `named` are the zooms at which it has its name there, in seconds a px. */
export function lookAtShown(timing: LineTiming, view: View, zones: Zones, now: Moment, named?: { readonly closest: number; readonly widest: number } | null): Gaze | null {
  if (timing.start !== "unknown" || timing.end !== "ongoing") return lookAt(timing, view, zones, now);
  // It has no length to go by. Where others hold the lanes from that far back, it shows only closer in.
  const zoom = SINCE_SECONDS / (STRETCH_SHARE * view.width);
  const since = SINCE_SECONDS * (named ? Math.max(1.5 * named.closest, Math.min(zoom, named.widest / 2)) / zoom : 1);
  const across = view.secPerPx * view.width;
  const isSeen = Math.abs(xOf(now, view) - view.width / 2) < view.width / 2 - EDGE_PX
    && (named ? view.secPerPx > 1.5 * named.closest && view.secPerPx < named.widest / 1.5 : across > since && across < 4 * since);
  return isSeen ? null : gazeOver(add(now, -since), now, STRETCH_SHARE, now, view.width);
}

export function lookAt(timing: LineTiming, view: View, zones: Zones, now: Moment): Gaze | null {
  if (!hasPlace(timing)) return null;
  const { start, end } = timing;
  // An event reaches as far as its one date does.
  const { from, to } = spanReach(start, end ?? "unknown", zones, now);
  const [left, right] = [xOf(from, view), xOf(to, view)];
  const width = right - left;
  if (left >= EDGE_PX && right <= view.width - EDGE_PX && width >= LEAST_PX && width <= view.width * MOST_SHARE) return null;
  // A minute at the present is on the screen however close one looks.
  if (diffSeconds(now, to) < 1 && right >= 0 && right <= view.width && left < 0 && diffSeconds(to, from) < 120) return null;

  const share = end === null ? DATE_SHARE : STRETCH_SHARE;
  const length = diffSeconds(to, from);
  // In the first moments of all, a thing can be far shorter than anything in a life.
  const closest = isNearBigBang(from) && length > 0 ? Math.min(CLOSEST_SECONDS, Math.max(0.01, 10 * length)) : CLOSEST_SECONDS;
  const least = closest * share;
  const short = least - length;
  return short > 0 ? gazeOver(add(from, -short / 2), add(to, short / 2), share, now, view.width) : gazeOver(from, to, share, now, view.width);
}
