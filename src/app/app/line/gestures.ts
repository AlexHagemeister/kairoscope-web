// Turns fingers into gestures: drag, pinch, tap, double-tap. It knows nothing about time or the
// line, and takes plain numbers so it can be tested without a browser.

export interface GestureHandlers {
  /** A finger touched the screen. A line still gliding from the last drag should stop. */
  onTouch(): void;
  /** The touch turned out to be a drag or a pinch, and not a tap. */
  onGrab(): void;
  onDrag(dx: number): void;
  /** Two fingers are down, with their middle at `x`. A pinch may follow. */
  onPinchStart(x: number): void;
  /** The point between two fingers went from `fromX` to `toX`. A factor above 1 zooms out. */
  onPinch(factor: number, fromX: number, toX: number): void;
  /** The last finger lifted from a drag or a pinch, still moving. */
  onRelease(motion: Motion): void;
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
  /** Where the pinch was. */
  x: number;
}

/** A finger that wanders further than this is dragging, not tapping. */
const TAP_SLOP_PX = 10;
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

  return {
    down(id: number, x: number, y: number, t: number) {
      fingers.set(id, { x, y });
      handlers.onTouch();
      const held = holding;
      cancelHold();
      if (fingers.size > 1) {
        if (start || held) grab();
        steps = [];
        if (fingers.size === 2) handlers.onPinchStart(pair().x);
        return;
      }
      start = { x, y, t };
      steps = [];
      pinch.endedAt = -Infinity;
      if (lastTap) {
        const near = Math.hypot(x - lastTap.x, y - lastTap.y) <= DOUBLE_TAP_PX;
        if (near && t - lastTap.t <= DOUBLE_TAP_MS) clearTimeout(lastTap.timer);
        else settleTap();
      }
      // A second tap that lingers is still a second tap.
      if (lastTap) return;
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
      if (start && Math.hypot(x - start.x, y - start.y) > TAP_SLOP_PX) grab();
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
        handlers.onDrag(x - was.x);
        remember({ t, px: x - was.x, zoom: 0 });
      }
    },

    up(id: number, t: number) {
      const point = fingers.get(id);
      if (!point) return;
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
        if (t - start.t <= TAP_MS) finishTap(point, t);
        else settleTap();
        start = null;
        return;
      }
      const pinched = t - pinch.endedAt <= PINCH_LIFT_MS;
      handlers.onRelease({
        pxPerMs: pinched ? 0 : speed(t, "px"),
        zoomPerMs: pinched ? speed(pinch.endedAt, "zoom") : 0,
        x: pinch.x,
      });
    },

    /** The system took the touch away: a notification pulled down, a call coming in. */
    cancel(id: number) {
      cancelHold();
      fingers.delete(id);
      start = null;
      settleTap();
      steps = [];
    },

    /** Every finger is gone, whatever was heard about them. */
    letGo() {
      cancelHold();
      fingers.clear();
      start = null;
    },

    stop() {
      clearTimeout(holdTimer);
      fingers.clear();
      if (lastTap) clearTimeout(lastTap.timer);
      lastTap = null;
    },
  };
}
