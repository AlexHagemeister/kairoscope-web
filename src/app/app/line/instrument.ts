// Runs the line on a canvas: holds the gaze, moves it with the fingers, draws, and keeps the beat.
// The time math is in core/view, the fingers in gestures.ts, and the drawing in draw.ts.

import { ageAt } from "@/core/beginning";
import { caption, fromUnixMs, type Moment } from "@/core/time";
import { deviceZone } from "@/core/time/intl-zones";
import { glideHome, HOME, isHome, isWidest, limit, pxFromNow, rest, travel, viewOf, zoom } from "@/core/view";
import { draw } from "./draw";
import { createGestures, type Motion } from "./gestures";
import { createSound } from "./sound";

/**
 * After the fingers lift, the line glides on, and this is how long it takes to lose most of its
 * speed. The prototype stopped dead: 0 brings that back.
 */
const GLIDE_MS = 250;
/** Slower than this at the lift, in px or in 1/300ths of a zoom step per ms, is a stop. */
const GLIDE_FROM = 0.05;
const ZOOM_PX = 300;

/** Pinching out by about a seventh is meant. Less is a wobble. */
const GATHER_FROM = 0.15;
/** One finger that stays and drags this far has gone somewhere on purpose. */
const DRAG_ON_PX = 10;

/** The present counts as out of reach once it is this far from the middle. */
const AWAY_PX = 30;
/** Sharper than this costs frames and is hard to see. The prototype's limit. */
const MAX_PIXEL_RATIO = 2;
/** After a pause or a slow frame, motion carries on from where it was instead of leaping. */
const LONGEST_FRAME_MS = 50;

export interface InstrumentEvents {
  onCaption(text: string): void;
  /** What to call that time, near the beginning, and how strongly to show it, 0 to 1. */
  onAge(name: string, strength: number): void;
  /** The present went out of reach, or came back. */
  onAway(away: boolean): void;
}

export interface Instrument {
  returnToNow(): void;
  setSoundOn(on: boolean): void;
  /** The intro is gone and the line is on the screen, so the ticking may start. */
  reveal(): void;
  stop(): void;
}

export function startInstrument(canvas: HTMLCanvasElement, events: InstrumentEvents): Instrument | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  const ctx = context;
  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
  const { fontFamily } = getComputedStyle(canvas);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const sound = createSound();
  // The other answer for how time opens (DESIGN.md). To remove it, delete this and `Shape`.
  const shape = new URLSearchParams(location.search).get("beginning") === "edge" ? "edge" : "opening";

  let gaze = HOME;
  let width = 0;
  let height = 0;
  let returning = false;
  let glide: Motion | null = null;
  /** How far the fingers have zoomed out in this touch, as a natural log, limit or not. */
  let zoomedOut = 0;
  let draggedSincePinch = 0;
  let away = false;
  let shownCaption = "";
  let shownAge = 0;
  let revealed = false;
  let frameId = 0;
  let lastFrame: number | null = null;
  let lastNow: Moment | null = null;

  const present = (): Moment => fromUnixMs(Date.now());

  function returnToNow() {
    glide = null;
    returning = true;
  }

  function zoomBy(factor: number, fromX: number, toX: number) {
    gaze = zoom(gaze, factor, fromX, toX, present(), width);
  }

  /**
   * All the way out should show all of time, and a pinch beside the dot leaves part of it off the
   * screen. So a pinch outward that ends there is followed by the return, and a wobble is not.
   */
  function gatherIfAllTheWayOut() {
    if (zoomedOut > GATHER_FROM && isWidest(gaze, present(), width)) returnToNow();
  }

  const gestures = createGestures({
    onTouch() {
      glide = null;
    },
    // Not on touch: the second tap on "double-tap to return" would stop the return the first began.
    onGrab() {
      returning = false;
      zoomedOut = 0;
    },
    onDrag(dx) {
      if (!returning) gaze = travel(gaze, -dx);
      draggedSincePinch += dx;
      if (Math.abs(draggedSincePinch) > DRAG_ON_PX) zoomedOut = 0;
    },
    onPinch(factor, fromX, toX) {
      zoomBy(factor, fromX, toX);
      zoomedOut += Math.log(factor);
      draggedSincePinch = 0;
    },
    onRelease(motion) {
      const speed = Math.max(Math.abs(motion.pxPerMs), Math.abs(motion.zoomPerMs) * ZOOM_PX);
      if (GLIDE_MS > 0 && speed > GLIDE_FROM && !calm.matches) glide = motion;
      gatherIfAllTheWayOut();
    },
    onDoubleTap: returnToNow,
  });

  function move(elapsed: number) {
    if (returning) {
      gaze = glideHome(gaze, elapsed);
      returning = !isHome(gaze);
    } else if (glide) {
      const { pxPerMs, zoomPerMs, x } = glide;
      const keep = Math.exp(-elapsed / GLIDE_MS);
      const ms = GLIDE_MS * (1 - keep); // the speed's integral over this frame
      if (pxPerMs) gaze = travel(gaze, -pxPerMs * ms);
      if (zoomPerMs) zoomBy(Math.exp(zoomPerMs * ms), x, x);
      glide = { x, pxPerMs: pxPerMs * keep, zoomPerMs: zoomPerMs * keep };
      if (Math.max(Math.abs(glide.pxPerMs), Math.abs(glide.zoomPerMs) * ZOOM_PX) < 0.005) glide = null;
      if (zoomPerMs) gatherIfAllTheWayOut();
    }
  }

  function render() {
    const now = present();
    if (lastNow && !returning) gaze = rest(gaze, lastNow, now);
    lastNow = now;
    gaze = limit(gaze, now, width);
    const view = viewOf(gaze, now, width);
    draw(ctx, { view, now, height, zone: deviceZone, locale, fontFamily, shape, ms: performance.now(), calm: calm.matches });

    const text = caption(view.center, view.secPerPx, deviceZone, locale, now);
    if (text !== shownCaption) events.onCaption((shownCaption = text));
    const age = ageAt(view.center, view.secPerPx);
    if (age || shownAge > 0) events.onAge(age?.name ?? "", (shownAge = age?.strength ?? 0));
    const isAway = Math.abs(pxFromNow(gaze)) > AWAY_PX;
    if (isAway !== away) events.onAway((away = isAway));
    return now;
  }

  function frame(time: number) {
    // First, so an error in one frame can never stop the clock.
    frameId = requestAnimationFrame(frame);
    if (width === 0 || height === 0) return;
    move(Math.min(LONGEST_FRAME_MS, lastFrame === null ? 0 : time - lastFrame));
    lastFrame = time;
    const now = render();
    if (revealed) sound.frame(now.sec);
  }

  function run() {
    cancelAnimationFrame(frameId);
    lastFrame = null;
    if (document.hidden) {
      gestures.letGo();
      sound.sleep();
    } else {
      sound.wake();
      frameId = requestAnimationFrame(frame);
    }
  }

  function fit() {
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Sizing a canvas clears it, so draw now rather than show one empty frame.
    if (width > 0 && height > 0) render();
  }

  const listening = new AbortController();
  const { signal } = listening;

  canvas.addEventListener("pointerdown", (e) => {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // The finger is already gone. The gesture still works, up to the edge of the canvas.
    }
    // The first finger of a new touch. If the phone never said the last ones lifted, they have.
    if (e.isPrimary) gestures.letGo();
    gestures.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  }, { signal });
  canvas.addEventListener("pointermove", (e) => gestures.move(e.pointerId, e.clientX, e.clientY, e.timeStamp), { signal });
  canvas.addEventListener("pointerup", (e) => gestures.up(e.pointerId, e.timeStamp), { signal });
  canvas.addEventListener("pointercancel", (e) => gestures.cancel(e.pointerId), { signal });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    returning = false;
    glide = null;
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
      zoomBy(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientX);
    } else {
      gaze = travel(gaze, e.deltaX);
    }
  }, { signal, passive: false });

  // A finger going down does not count as permission to play sound on a phone. Lifting it does.
  for (const type of ["pointerdown", "pointerup", "click"] as const) {
    document.addEventListener(type, sound.unlock, { signal });
  }
  document.addEventListener("visibilitychange", run, { signal });
  window.addEventListener("pageshow", run, { signal });

  const sizes = new ResizeObserver(fit);
  sizes.observe(canvas);
  run();

  return {
    returnToNow,
    setSoundOn: sound.setOn,
    reveal() {
      revealed = true;
    },
    stop() {
      cancelAnimationFrame(frameId);
      sizes.disconnect();
      listening.abort();
      gestures.stop();
      sound.close();
    },
  };
}
