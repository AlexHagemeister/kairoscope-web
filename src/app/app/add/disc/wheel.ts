// The disc in the hand: a finger turns a ring one to one, and once it leaves the ring only ever slows
// down, like a heavy wheel. What a turn means is in core/when/disc. This knows no screen and no React.

import { add, compare, diffSeconds, earliest, latest } from "@/core/time";
import { alikeAt, GRAINS, markAt, restAt, spanOf, stops, take, tapped, type Disc, type DiscTime, type Grain, type Limits, type Stand, type Turn } from "@/core/when";
import { gearsOf, markUnder, ringOf, UNITS, type Gears } from "./gears";

/** Faster than this, in px a second, is a throw. */
const THROWN = 20;
const FASTEST = 5200;
const MOVES_PX = 5;
const TAP_MS = 600;
/**
 * One more tap this soon, or before the ring has come to rest, is the same choice when it is on the same mark
 * or within so many px of the first: a double-tap never lets go of what it just said.
 */
const AGAIN_MS = 350;
const AGAIN_PX = 24;
/** How a wheel loses its speed. It begins as fast as the finger was. */
const SLOWS = 3.5;
/** A drift by itself never goes faster than about this, in px a second. */
const DRIFTS = 90;
/** A tap is louder than a mark going by. */
const TAPPED = 1.2;

export interface WheelEvents {
  /** What it says while it turns, or null once it rests. */
  onReading(stand: Stand | null): void;
  /** It came to rest after a finger. */
  onRest(stand: Stand): void;
  /** A mark of this ring went by, or was tapped. */
  click(ring: number, loud: number, late: number): void;
  /** There is something to draw. */
  onMove(): void;
}
interface Motion {
  /** From rest to rest, or slowing from the pace of the finger. */
  runs: boolean;
  from: number;
  by: number;
  seconds: number;
  gone: number;
  /** Where it ends, or null when that is only known there. */
  to: Stand | null;
  /** All of it goes where the answer is, and says nothing on the way. */
  quiet?: boolean;
}
interface Hand {
  id: number;
  grain: Exclude<Grain, "minute">;
  x: number;
  y: number;
  /** Where the finger and the ring were when it took hold. */
  along: number;
  from: number;
  since: number;
  seen: number;
  /** The mark that was under the finger when it came down, or null where nothing is engraved. */
  mark: number | null;
  /** It stopped a ring that had been let fly. */
  caught: boolean;
  /** The second tap of a double-tap. */
  isAgain: boolean;
  moved: boolean;
  trail: [number, number][];
}

export type Wheel = ReturnType<typeof createWheel>;
export function createWheel(first: { disc: Disc; limits: Limits; stand: Stand }, isCalm: () => boolean, events: WheelEvents) {
  let { disc, limits, stand } = first;
  let gears: Gears = gearsOf(disc);
  /** Where it stands has been said, or is where the answer is. */
  let isTold = true;
  let at: DiscTime = stand.at;
  let turning: { turn: Turn; ring: number; carries: boolean } | null = null;
  let px = 0;
  let mark = 0;
  let reading: Stand | null = null;
  let motion: Motion | null = null;
  let hand: Hand | null = null;
  /** The last tap of a finger. */
  let last: { grain: Grain; mark: number | null; x: number; y: number; time: number } | null = null;

  const within = (ring: number, time: DiscTime) => {
    const { from, to } = stops(disc, UNITS[ring], limits);
    return latest(from, earliest(time, to));
  };
  const markOn = (ring: number, grain: Grain, place: number) => markAt(disc, grain, within(ring, gears.time(ring, place)));
  const pxOf = (ring: number) => (turning?.ring === ring ? px : gears.place(ring, at));
  /** The mark engraved at a place on a ring. Past the present and before the Big Bang there is none. */
  function markThere(grain: Exclude<Grain, "minute">, place: number): number | null {
    const i = markUnder(disc, gears, grain, place);
    const [begins, ends] = gears.edges(grain, i);
    return place >= begins && place < ends ? i : null;
  }
  const station = (i: number) => {
    const { turn, ring } = turning!;
    const rests = restAt(disc, turn, i, limits);
    return rests && { stand: rests, px: gears.place(ring, rests.at) };
  };

  function lead(turn: Turn, grain: Grain) {
    const ring = ringOf(grain);
    turning = { turn, ring, carries: GRAINS.indexOf(turn.from.said ?? "far") > GRAINS.indexOf(turn.grain) && turn.from.said !== null };
    px = gears.place(ring, at);
    mark = markAt(disc, turn.grain, at);
  }
  function read() {
    const next = restAt(disc, turning!.turn, mark, limits);
    if (!next) return;
    reading = next;
    events.onReading(reading);
  }
  /** Turns the ring there, as far as it goes, and clicks for every mark on the way. */
  function turnTo(to: number, seconds: number): number {
    const { ring, turn } = turning!;
    const time = gears.time(ring, to);
    at = within(ring, time);
    px = compare(at, time) === 0 ? to : gears.place(ring, at);
    const i = markAt(disc, turn.grain, at);
    if (i !== mark) {
      const count = Math.abs(i - mark);
      for (let k = Math.max(0, count - 3); k < count; k++) events.click(ring, 1, ((k + 0.5) / count) * Math.min(seconds, 0.03));
      mark = i;
      read();
    }
    events.onMove();
    return px;
  }

  function rest(next: Stand) {
    ({ at } = stand = next);
    isTold = true;
    turning = motion = reading = null;
    events.onReading(null);
    events.onMove();
    events.onRest(next);
  }
  /** From rest to rest. */
  function drift(to: { stand: Stand; px: number }, seconds: number) {
    const by = to.px - px;
    if (isCalm() || Math.abs(by) < 0.3) {
      turnTo(to.px, 0);
      return rest(to.stand);
    }
    motion = { runs: false, from: px, by, seconds, gone: 0, to: to.stand };
    events.onMove();
  }
  /** The finger left at `pace` px a second. */
  function letGo(pace: number) {
    const { ring, turn } = turning!;
    if (Math.abs(pace) >= THROWN) {
      const way = Math.sign(pace);
      const far = Math.abs(pace) * (0.34 + 0.4 * Math.min(1, Math.abs(pace) / 1800));
      const k = markOn(ring, turn.grain, px + way * far);
      // Where it would stop by itself is stretched or shortened a little, so that it stops where a mark says it does.
      let best: { stand: Stand | null; dist: number } | null = null;
      for (let i = k - 2; i <= k + 2; i++) {
        const one = station(i);
        const dist = one ? (one.px - px) * way : 0;
        if (one && dist >= Math.min(far * 0.45, 12) && (!best || Math.abs(dist - far) < Math.abs(best.dist - far))) best = { stand: one.stand, dist };
      }
      // Too slow to get there. It runs out where it is, and from there drifts to the middle of that mark.
      if (best && best.dist > far * 1.6 + 8) best = { stand: null, dist: far };
      // Into the present, or the other end of a stretch, it runs up against the stop.
      if (!best) {
        const { from, to } = stops(disc, UNITS[ring], limits);
        const dist = Math.abs(gears.place(ring, way > 0 ? to : from) - px);
        if (dist > 1) best = { stand: null, dist: Math.min(dist, far) };
      }
      if (best) {
        const by = way * best.dist;
        if (!isCalm()) return void (motion = { runs: true, from: px, by, seconds: (SLOWS * best.dist) / Math.abs(pace), gone: 0, to: best.stand });
        turnTo(px + by, 0);
        if (best.stand) return rest(best.stand);
      }
    }
    const to = station(mark) ?? station(mark - 1) ?? station(mark + 1);
    if (!to) {
      // Nothing can be said on this ring. What a ring said that was caught before it came to rest is not lost.
      const isNews = !isTold;
      go(stand);
      if (isNews) events.onRest(stand);
      return;
    }
    drift(to, 0.5 + Math.abs(to.px - px) / DRIFTS);
  }
  /** Where a ring drifts by itself, as after a tap, is known before it is there. So it counts from the moment a finger does the next thing. */
  function arrive() {
    if (!motion?.to || motion.runs || motion.quiet) return;
    stand = motion.to;
    isTold = true;
    reading = null;
    events.onReading(null);
    events.onRest(stand);
  }
  /** Where a mark is once everything that turns by itself is there. */
  function markThen(grain: Grain, i: number): number {
    const isRunBy = motion !== null && !motion.runs && (turning?.ring ?? 0) < ringOf(grain);
    return isRunBy ? alikeAt(disc, grain, i, (motion!.to ?? stand).at) : i;
  }
  /** The finger takes hold of a ring where it is now. */
  function hold(grain: Grain) {
    const ring = ringOf(grain);
    const i = markAt(disc, UNITS[ring], at);
    const then = markThen(UNITS[ring], i);
    // The coarser rings are there at once, and this one stays where the finger has it.
    if (then !== i) at = add(spanOf(disc, UNITS[ring], then).from, diffSeconds(at, spanOf(disc, UNITS[ring], i).from));
    arrive();
    // Caught while it ran, what was said so far stays said.
    if (reading) [stand, isTold] = [reading, false];
    motion = null;
    const turn = take(stand, grain);
    lead(turning?.ring === ring && turning.carries && turning.turn.grain === turn.grain ? turning.turn : turn, grain);
    last = null;
    read();
  }
  /** All of it to where an answer is. The outer ring leads, and nothing is said. */
  function go(to: Stand) {
    // A finger that turns it says what comes next.
    if (hand?.moved) return;
    turning = reading = motion = null;
    events.onReading(null);
    [stand, isTold] = [to, true];
    const [from, by] = [gears.place(0, at), gears.place(0, to.at) - gears.place(0, at)];
    if (isCalm() || compare(at, to.at) === 0) at = to.at;
    else motion = { runs: false, from, by, seconds: Math.abs(by) < 0.1 ? 0.35 : 0.7 + 0.5 * Math.min(1, Math.abs(by) / 1200), gone: 0, to, quiet: true };
    events.onMove();
  }
  /** Whatever still turns is where it was going, so that what is said is never still on its way. */
  function finish() {
    if (hand) return;
    if (motion?.quiet) {
      ({ at } = stand);
      motion = null;
      events.onMove();
    } else if (motion) rest(motion.to ?? reading ?? stand);
  }

  return {
    get disc() { return disc; },
    get gears() { return gears; },
    get at() { return at; },
    get stand() { return reading ?? stand; },
    /** What was said last, wherever it is by now. */
    get told() { return stand; },
    /** Where a ring stands, in px. */
    px: pxOf,
    leads: (ring: number) => turning?.ring === ring,
    get isMoving() { return motion !== null || hand !== null; },
    get isHeld() { return hand !== null; },
    go,
    finish,
    set(next: { disc: Disc; limits: Limits }) {
      if (next.disc !== disc) gears = gearsOf(next.disc);
      ({ disc, limits } = next);
      events.onMove();
    },
    tick(seconds: number) {
      if (!motion) return;
      const now = motion;
      now.gone += seconds;
      const x = Math.min(1, now.gone / now.seconds);
      const share = now.runs ? 1 - (1 - x) ** SLOWS : x * x * x * (10 - 15 * x + 6 * x * x);
      if (now.quiet) {
        at = x < 1 ? gears.time(0, now.from + now.by * share) : now.to!.at;
        if (x >= 1) motion = null;
        return;
      }
      turnTo(now.from + now.by * share, seconds);
      if (x < 1) return;
      motion = null;
      if (now.to) rest(now.to);
      else letGo(0);
    },
    down(id: number, grain: Exclude<Grain, "minute">, along: number, x: number, y: number, time: number) {
      if (hand) return false;
      const from = pxOf(ringOf(grain));
      const touched = markThere(grain, from + along);
      const mark = touched === null ? null : markThen(grain, touched);
      const isAgain = last?.grain === grain && ((motion !== null && !motion.quiet) || time - last.time < AGAIN_MS) &&
        (last.mark === mark || Math.hypot(x - last.x, y - last.y) < AGAIN_PX);
      const caught = motion?.runs === true;
      hand = { id, grain, x, y, along, from, since: time, seen: time, mark, caught, isAgain, moved: false, trail: [] };
      // Only a ring that was let fly is caught. Anything else goes on to where it is going, until the finger turns it.
      if (caught) hold(grain);
      events.onMove();
      return true;
    },
    move(id: number, along: number, x: number, y: number, time: number) {
      if (hand?.id !== id) return;
      if (!hand.moved && Math.hypot(x - hand.x, y - hand.y) > MOVES_PX) {
        hand.moved = true;
        const isOnItsWay = motion !== null;
        if (!hand.caught) hold(hand.grain);
        // It may have turned under the finger since that came down.
        hand.from = px;
        if (isOnItsWay) hand.along = along;
        hand.trail = [[hand.seen, px]];
      }
      const wants = hand.from - (along - hand.along);
      if (hand.moved) {
        const got = turnTo(wants, (time - hand.seen) / 1000);
        // At the stop the finger slides, and takes hold again on the way back.
        if (Math.abs(got - wants) > 0.01) Object.assign(hand, { from: got, along });
      }
      hand.seen = time;
      if (hand.moved) hand.trail.push([time, px]);
      while (hand.trail.length > 2 && time - hand.trail[0][0] > 70) hand.trail.shift();
    },
    up(id: number, time: number, isTaken: boolean) {
      if (hand?.id !== id) return;
      const { moved, caught, since, trail, grain, mark, isAgain, x, y } = hand;
      hand = null;
      if (moved) {
        const [a, b] = [trail[0], trail.at(-1)!];
        const pace = b[0] - a[0] > 8 && time - b[0] < 50 ? ((b[1] - a[1]) / (b[0] - a[0])) * 1000 : 0;
        return letGo(Math.max(-FASTEST, Math.min(FASTEST, pace)));
      }
      if (caught) return letGo(0);
      if (isTaken || isAgain || time - since > TAP_MS) return;
      if (mark !== null) this.tap(grain, mark);
      last = { grain, mark, x, y, time };
    },
    /** Also for a key or a voice. */
    tap(grain: Grain, i: number) {
      last = null;
      const from = motion?.to && !motion.runs && !motion.quiet ? motion.to : stand;
      const next = tapped(disc, from, grain, i, limits);
      if (!next) return;
      arrive();
      motion = null;
      events.click(ringOf(grain), TAPPED, 0);
      if (compare(next.at, stand.at) === 0 && compare(at, stand.at) === 0) return rest(next);
      lead(take(stand, grain, true), grain);
      const to = gears.place(turning!.ring, next.at);
      drift({ stand: next, px: to }, 0.42 + Math.min(0.6, Math.abs(to - px) / 500));
    },
  };
}
