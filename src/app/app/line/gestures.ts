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
  /** One tap, at once. A second one may still be coming, so this is only for showing it was felt. */
  onFirstTap?(x: number, y: number): void;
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
  let lastTap: (Point & { t: number; timer: ReturnType<typeof setTimeout> }) | null = null;
  let steps: Step[] = [];
  /** What the one finger is doing. Null for a finger that was ever part of a pinch: it only drags. */
  let thumb: Thumb | null = null;
  /** Where that finger came down. */
  let downX = 0;
  /** It came down on a control, whose taps are its own. */
  let onControl = false;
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
      handlers.onDoubleTap();
    } else {
      lastTap = { ...point, t, timer: setTimeout(settleTap, DOUBLE_TAP_MS) };
      handlers.onFirstTap?.(point.x, point.y);
    }
  }

  function lifted(id: number, t: number) {
    const point = fingers.get(id)!;
    fingers.delete(id);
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
      if (onControl) settleTap();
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
      const isSecondTap = lastTap !== null && Math.hypot(x - lastTap.x, y - lastTap.y) <= DOUBLE_TAP_PX && t - lastTap.t <= DOUBLE_TAP_MS;
      handlers.onTouch(fingers.size > 1 || onAControl || isSecondTap ? null : { x, y });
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
      onControl = onAControl;
      steps = [];
      pinch.endedAt = -Infinity;
      if (lastTap) {
        if (isSecondTap && !onControl) clearTimeout(lastTap.timer);
        else settleTap();
      }
      // A second tap that lingers is still a second tap.
      if (lastTap || onControl) return;
      holdTimer = setTimeout(() => {
        if (!start || !handlers.onHold?.(start.x, start.y)) return;
        start = null;
        holding = true;
      }, TAP_MS);
    },

    move(id: number, x: number, y: number, t: number) {
      const was = fingers.get(id);
      if (!was) return;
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
    },

    /** Every finger is gone, whatever was heard about them. */
    letGo() {
      cancelHold();
      if (fingers.size > 0) handlers.onLift?.();
      fingers.clear();
      start = thumb = null;
    },

    stop() {
      clearTimeout(holdTimer);
      fingers.clear();
      if (lastTap) clearTimeout(lastTap.timer);
      lastTap = null;
    },
  };
}
