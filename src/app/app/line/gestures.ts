// Turns fingers into gestures: drag, slide, pinch, tap, double-tap. It knows nothing about time or
// the line, and takes plain numbers so it can be tested without a browser. What one finger means, and
// how far it zooms, is in core/view.

import { slid, TAP_PX, thumbDown, thumbTo, type Thumb } from "@/core/view";

export interface GestureHandlers {
  /**
   * A finger touched the screen. A line still gliding from the last drag should stop. `at` is where, for one
   * that may be a tap of its own: not a second finger, the second tap of two, or a touch on a control.
   */
  onTouch(at: { x: number; y: number } | null): void;
  /** The last finger is gone, whatever it did. Comes after what it did. */
  onLift?(): void;
  /** The touch turned out to be a drag or a pinch, and not a tap. */
  onGrab(): void;
  onDrag(dx: number): void;
  /**
   * One finger goes up or down, which zooms. `turned` when it was dragging before. If it was not, the
   * few px it seemed to drag until this was clear were not meant.
   */
  onSlideStart(turned: boolean): void;
  /** The slide was a drag all along, that has gone this far since the finger came down. */
  onSlideUndone(dx: number): void;
  /** By this much, as a natural log of the zoom. Above 0 zooms out. */
  onSlide(by: number): void;
  /** Two fingers are down, with their middle at `x`. A pinch may follow. */
  onPinchStart(x: number): void;
  /** The point between two fingers went from `fromX` to `toX`. A factor above 1 zooms out. */
  onPinch(factor: number, fromX: number, toX: number): void;
  /** The last finger lifted from a drag, a slide, or a pinch, still moving. */
  onRelease(motion: Motion): void;
  /** The phone took the touch of one finger for itself. */
  onTaken?(): void;
  onDoubleTap(): void;
  /**
   * One tap, at once. A second one may still be coming, so this is for showing it was felt, or for what can be taken
   * back. Say true when it began something: for SETTLE_MS nothing else is then heard but a second tap that takes it back.
   */
  onFirstTap?(x: number, y: number): boolean | void;
  /** DOUBLE_TAP_MS after a tap that began something, and no second one is on its way. */
  onAlone?(): void;
  /** What a tap began is there to be touched. */
  onSettled?(): void;
  /** Whether what a tap began is as it was, so that a second tap may take it back. */
  mayTakeBack?(): boolean;
  /** A second tap took back what the first began. No `onDoubleTap` comes too. */
  onTakenBack?(): void;
  /** One tap that did not turn into a double-tap, so it comes DOUBLE_TAP_MS late. */
  onTap?(x: number, y: number): void;
  /**
   * One finger has rested in place long enough to mean something by it. Say true to take it: the
   * line then stays still, and the finger is followed until it lifts or is taken away.
   */
  onHold?(x: number, y: number): boolean;
  onHoldMove?(x: number, y: number): void;
  onHoldEnd?(): void;
  /** A second finger came down, or the phone took the touch. */
  onHoldCancel?(): void;
}

/** How fast the fingers were going when they left, per ms. */
export interface Motion {
  pxPerMs: number;
  /** Of the natural log of the zoom. */
  zoomPerMs: number;
  /** Where the pinch was. Null after a slide, which zooms around no finger. */
  x: number | null;
}

/** A finger held longer than this is not tapping. It is holding. */
const TAP_MS = 500;
/** From one tap's end to the next one's start. The prototype's 300 ms. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 40;
/** What a tap began takes no touch for this long, since a finger could only mean what stood there before. */
const SETTLE_MS = 700;
/** Speed is measured over the last moments only, so a drag that stops first does not glide. */
const SPEED_MS = 80;
/** The two fingers of a pinch rarely lift together. Within this long, it still counts as a pinch. */
const PINCH_LIFT_MS = 120;

interface Point {
  x: number;
  y: number;
}
interface Step {
  t: number;
  px: number;
  zoom: number;
}

export function createGestures(handlers: GestureHandlers) {
  const fingers = new Map<number, Point>();
  let start: (Point & { t: number }) | null = null; // null once this touch cannot be a tap
  /** A tap has begun something that is not settled. `second` is a finger that may be taking it back. */
  let begun: (Point & { age: "new" | "alone" | "settled"; isTold: boolean; second: Point | null; timers: ReturnType<typeof setTimeout>[] }) | null = null;
  /** The last finger came down in that time. */
  let isQuiet = false;
  /** Where and when the last double-tap ended. A third tap right after it means nothing. */
  let doubled: (Point & { t: number }) | null = null;
  let lastTap: (Point & { t: number; timer: ReturnType<typeof setTimeout> }) | null = null;
  let steps: Step[] = [];
  /** What the one finger is doing. Null for a finger that was ever part of a pinch: it only drags. */
  let thumb: Thumb | null = null;
  /** Where that finger came down. */
  let downX = 0;
  /** It came down on a control, whose taps are its own, or right after a double-tap. */
  let isTapless = false;
  const pinch = { x: 0, endedAt: -Infinity };
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let holding = false;

  function cancelHold() {
    clearTimeout(holdTimer);
    if (!holding) return;
    holding = false;
    handlers.onHoldCancel?.();
  }

  const pair = () => {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  function speed(t: number, of: "px" | "zoom"): number {
    const recent = steps.filter((step) => t - step.t <= SPEED_MS);
    return recent.reduce((sum, step) => sum + step[of], 0) / SPEED_MS;
  }

  function remember(step: Step) {
    steps = steps.filter(({ t }) => step.t - t <= SPEED_MS);
    steps.push(step);
  }

  /** No second tap is coming for the last one, so it was a tap by itself. */
  function settleTap() {
    if (!lastTap) return;
    const { x, y, timer } = lastTap;
    clearTimeout(timer);
    lastTap = null;
    handlers.onTap?.(x, y);
  }

  const isNear = (one: Point, x: number, y: number) => Math.hypot(x - one.x, y - one.y) <= DOUBLE_TAP_PX;

  function begin({ x, y }: Point) {
    const grow = (age: "alone" | "settled", ms: number) => setTimeout(() => {
      if (begun) begun.age = age;
      tellBegun();
    }, ms);
    begun = { x, y, age: "new", isTold: false, second: null, timers: [grow("alone", DOUBLE_TAP_MS), grow("settled", SETTLE_MS)] };
  }
  /** Says what is due by now, once no finger is down that could still change it. */
  function tellBegun() {
    if (!begun || begun.second || begun.age === "new") return;
    if (!begun.isTold) {
      begun.isTold = true;
      handlers.onAlone?.();
    }
    if (begun.age !== "settled" || fingers.size > 0) return;
    begun = null;
    handlers.onSettled?.();
  }
  function liftedQuiet(t: number) {
    if (!begun || fingers.size > 0) return;
    const { second, timers } = begun;
    begun.second = null;
    if (!second || !(handlers.mayTakeBack?.() ?? true)) return tellBegun();
    timers.forEach(clearTimeout);
    begun = null;
    doubled = { ...second, t };
    handlers.onTakenBack?.();
  }

  function grab() {
    start = null;
    clearTimeout(holdTimer);
    settleTap();
    handlers.onGrab();
  }

  function finishTap(point: Point, t: number) {
    if (lastTap) {
      clearTimeout(lastTap.timer);
      lastTap = null;
      doubled = { ...point, t };
      handlers.onDoubleTap();
    } else if (handlers.onFirstTap?.(point.x, point.y)) begin(point);
    else lastTap = { ...point, t, timer: setTimeout(settleTap, DOUBLE_TAP_MS) };
  }

  function lifted(id: number, t: number) {
    const point = fingers.get(id)!;
    fingers.delete(id);
    if (begun) return liftedQuiet(t);
    clearTimeout(holdTimer);
    if (holding) {
      holding = false;
      handlers.onHoldEnd?.();
      return;
    }
    if (fingers.size === 1) pinch.endedAt = t;
    // Of three fingers, the two that stay are another pinch.
    if (fingers.size === 2) handlers.onPinchStart(pair().x);
    if (fingers.size > 0) return;
    if (start) {
      if (isTapless) {
        settleTap();
        if (doubled) doubled.t = t;
      }
      else if (t - start.t <= TAP_MS) finishTap(point, t);
      else settleTap();
      start = null;
      return;
    }
    if (thumb?.means === "zoom") {
      handlers.onRelease({ pxPerMs: 0, zoomPerMs: speed(t, "zoom"), x: null });
      return;
    }
    const pinched = t - pinch.endedAt <= PINCH_LIFT_MS;
    handlers.onRelease({
      pxPerMs: pinched ? 0 : speed(t, "px"),
      zoomPerMs: pinched ? speed(pinch.endedAt, "zoom") : 0,
      x: pinch.x,
    });
  }

  return {
    /**
     * `mayZoom` is false where a slide up or down is not the line's. A touch that begins `onAControl` can
     * drag, slide, or pinch, and never taps or holds.
     */
    down(id: number, x: number, y: number, t: number, mayZoom = true, onAControl = false) {
      fingers.set(id, { x, y });
      isQuiet = begun !== null;
      if (begun) {
        begun.second = fingers.size === 1 && !onAControl && isNear(begun, x, y) ? { x, y } : null;
        thumb = null;
        return;
      }
      const isSecondTap = lastTap !== null && isNear(lastTap, x, y) && t - lastTap.t <= DOUBLE_TAP_MS;
      const isThirdTap = doubled !== null && isNear(doubled, x, y) && t - doubled.t <= DOUBLE_TAP_MS;
      if (!isThirdTap) doubled = null;
      handlers.onTouch(fingers.size > 1 || onAControl || isSecondTap || isThirdTap ? null : { x, y });
      const held = holding;
      cancelHold();
      if (fingers.size > 1) {
        if (start || held) grab();
        steps = [];
        thumb = null;
        if (fingers.size === 2) handlers.onPinchStart(pair().x);
        return;
      }
      start = { x, y, t };
      thumb = mayZoom ? thumbDown(x, y, t) : null;
      downX = x;
      isTapless = onAControl || isThirdTap;
      steps = [];
      pinch.endedAt = -Infinity;
      if (lastTap) {
        if (isSecondTap && !isTapless) clearTimeout(lastTap.timer);
        else settleTap();
      }
      // A second tap that lingers is still a second tap.
      if (lastTap || isTapless) return;
      holdTimer = setTimeout(() => {
        if (!start || !handlers.onHold?.(start.x, start.y)) return;
        start = null;
        holding = true;
      }, TAP_MS);
    },

    move(id: number, x: number, y: number, t: number) {
      const was = fingers.get(id);
      if (!was) return;
      if (begun) {
        fingers.set(id, { x, y });
        if (begun.second && Math.hypot(x - begun.second.x, y - begun.second.y) > TAP_PX) begun.second = null;
        return tellBegun();
      }
      if (holding) {
        fingers.set(id, { x, y });
        handlers.onHoldMove?.(x, y);
        return;
      }
      if (start && Math.hypot(x - start.x, y - start.y) > TAP_PX) grab();
      if (fingers.size === 2) {
        const before = pair();
        fingers.set(id, { x, y });
        const after = pair();
        if (before.distance > 0 && after.distance > 0) {
          const factor = before.distance / after.distance;
          handlers.onPinch(factor, before.x, after.x);
          remember({ t, px: 0, zoom: Math.log(factor) });
          pinch.x = after.x;
        }
      } else {
        fingers.set(id, { x, y });
        if (fingers.size > 2) return;
        const before = thumb;
        if (thumb) thumb = thumbTo(thumb, x, y, t);
        // After a turn, the glide is only of what came after it.
        if (before?.means && before.means !== thumb?.means && !thumb?.undone) steps = [];
        if (before && thumb?.means === "zoom") {
          if (before.means !== "zoom") handlers.onSlideStart(before.means !== null);
          const by = slid(before, thumb);
          handlers.onSlide(by);
          remember({ t, px: x - was.x, zoom: by });
          return;
        }
        remember({ t, px: x - was.x, zoom: 0 });
        if (thumb?.undone) {
          handlers.onSlideUndone(x - downX);
          return;
        }
        handlers.onDrag(x - was.x);
      }
    },

    up(id: number, t: number) {
      if (!fingers.has(id)) return;
      lifted(id, t);
      if (fingers.size === 0) handlers.onLift?.();
    },

    /** The system took the touch away: a notification pulled down, a call coming in. */
    cancel(id: number) {
      cancelHold();
      fingers.delete(id);
      if (begun) {
        begun.second = null;
        return tellBegun();
      }
      const alone = thumb !== null;
      start = thumb = null;
      settleTap();
      steps = [];
      if (alone) handlers.onTaken?.();
      if (fingers.size === 0) handlers.onLift?.();
    },

    /** The app left the screen, and took every finger with it. */
    takenAway() {
      if (thumb && fingers.size > 0) handlers.onTaken?.();
      this.letGo();
      // The second tap that held it back is gone too.
      settleTap();
    },

    /** Every finger is gone, whatever was heard about them. */
    letGo() {
      cancelHold();
      if (fingers.size > 0) handlers.onLift?.();
      fingers.clear();
      start = thumb = null;
      if (begun) begun.second = null;
      tellBegun();
    },

    /** Whether what a tap just began, or a touch in the time it takes to settle, is the last there was: the phone is to make nothing more of it. */
    isQuiet: () => isQuiet || begun !== null,

    stop() {
      clearTimeout(holdTimer);
      fingers.clear();
      if (lastTap) clearTimeout(lastTap.timer);
      begun?.timers.forEach(clearTimeout);
      lastTap = begun = null;
    },
  };
}
