// Runs the line on a canvas: holds the gaze, moves it with the fingers, draws, and keeps the beat.
// The time math is in core/view, the fingers in gestures.ts, and the drawing in draw.ts.

import { ageAt } from "@/core/beginning";
import { caption, diffSeconds, fromUnixMs, type Moment, type View } from "@/core/time";
import { deviceZone } from "@/core/time/intl-zones";
import {
  AT_PRESENT_PX, endOf, flight, HOME, isWidest, limit, looksStill, PINCH_PX, pxFromNow, rest, SLIDE_GLIDE_MS, SLOW_SLIDE_PX, startReturn, stepReturn, strengthOf,
  thumbHolds, travel, viewOf, zoom, zoomFrom,
  type Gaze, type Return, type Zoom,
} from "@/core/view";
import type { Beginning } from "./beginning";
import { draw } from "./draw";
import { createGestures } from "./gestures";
import { player } from "../player";
import { createSound } from "./sound";

/**
 * After the fingers lift, the line glides on, and this is how long it takes to lose most of its
 * speed. The prototype stopped dead: 0 brings that back.
 */
const GLIDE_MS = 250;
/** Slower than this at the lift, in px per ms, is a stop. */
const GLIDE_FROM = 0.05;
/** And a glide this slow has ended. */
const GLIDE_TO = 0.005;
/** How long it takes to go to something that was tapped. */
const FLIGHT_MS = 900;
/** How long the fog's clouds take to go while the line rushes through them, and to come back. */
const CLOUDS_MS = 90;
/** A swept thumb zooms as fast as a journey does. From this on it rushes, in powers of e a ms. */
const RUSH = 0.01;
/** This close to the top or bottom of the screen, a slide up or down is the phone's: home, or its notices. */
const PHONES_PX = 34;

/** Pinching out by about a seventh is meant. Less is a wobble. */
const GATHER_FROM = 0.15;
/** One finger that stays and drags this far has gone somewhere on purpose. */
const DRAG_ON_PX = 10;
/** A touch that moved the line this far, or zoomed by this power of e, has done what a hint asks for. */
const TRAVELED_PX = 60;
const ZOOMED = 0.5;

/** What a finger did before it was clear what it meant is given back in this long. */
const GIVE_BACK_MS = 100;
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
  /** One touch moved the line that way, and clearly so. */
  onMoved(how: "travel" | "slide" | "pinch"): void;
  /** Whether a finger that comes down there would scroll something, if it goes up or down. */
  scrolls(y: number): boolean;
}

/** What is on the line. It draws over the ruler, and gets the taps. */
export interface Things {
  draw(ctx: CanvasRenderingContext2D, view: View, now: Moment, height: number, beginning: Beginning): void;
  /** How strong the ruler's words are, 0 to 1, on a screen this tall. */
  rulerWords(height: number): number;
  /** A finger came down there on a line that stood still, and may be a tap. */
  touch(x: number, y: number): void;
  /** It is no tap, or it is over. */
  untouch(): void;
  /** Touched, and it may yet be a double-tap. True when that began something at once. */
  press(x: number, y: number): boolean;
  /** After `press`, once no second tap is coming. It means what the finger was on then. */
  tap(x: number): void;
  /** What `press` began: no second tap came at once, it may be touched, a second tap may still undo it, and it did. */
  alone(): void;
  settled(): void;
  mayTakeBack(): boolean;
  /** Where they were looking before it. */
  takeBack(): Gaze | null;
  /** A finger rests there. True when it means something. */
  hold(x: number, y: number): boolean;
  holdMove(x: number, y: number): void;
  holdEnd(): void;
  holdCancel(): void;
  /** The line rests on the time it is at, and the present moves on. */
  holds(): boolean;
}

export interface Instrument {
  returnToNow(): void;
  goTo(gaze: Gaze): void;
  /** Ends such a flight where it is. */
  stay(): void;
  /** Where a return or a flight under way will end. Without one, where the line is. */
  heading(): Gaze;
  setSoundOn(on: boolean): void;
  /** The intro is gone and the line is on the screen, so the ticking may start. */
  reveal(): void;
  stop(): void;
}

/** `returnText` is over the canvas, and keeps its own taps. */
export function startInstrument(canvas: HTMLCanvasElement, returnText: HTMLElement, things: Things, events: InstrumentEvents): Instrument | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  const ctx = context;
  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
  const { fontFamily } = getComputedStyle(canvas);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const sound = createSound();
  // The other answer for how time opens (DESIGN.md). To remove it, delete this and `Shape`.
  const shape = new URLSearchParams(location.search).get("beginning") === "edge" ? "edge" : "opening";

  // The other answer for which way a slide zooms (DESIGN.md). To remove it, delete this and its two uses.
  const way = new URLSearchParams(location.search).get("up") === "in" ? -1 : 1;

  let gaze = HOME;
  let width = 0;
  let height = 0;
  let returning: Return | null = null;
  /** How the pinch zooms, and the glide after it. One that began near the beginning holds the light. */
  let pinchZoom: Zoom = zoom;
  /** Where on the screen a slide zooms around. */
  let slideX = 0;
  /** This touch has zoomed by sliding, or the last one did. */
  let slid = false;
  /** The return text stands where a thumb rests, so a drag that begins on it is the line's too. */
  let textDown = false;
  let textMoved = false;
  /** How far off the gaze the line is still drawn. */
  let givingBack: { px: number; zoom: number; t: number } | null = null;
  /** What the finger found, to go back to when the touch was not meant for the line. */
  let found: { gaze: Gaze; now: Moment } | null = null;
  /** How much the fog billows, 0 to 1. */
  let clouds = 1;
  /** `perE` is how many px zooming by a factor of e counts as, and `ms` how long it takes to slow. */
  let glide: { pxPerMs: number; zoomPerMs: number; x: number; perE: number; ms: number } | null = null;
  let going: { from: Gaze; to: Gaze; t: number } | null = null;
  /** The finger came down on a moving line, to stop it and not to touch what was passing. */
  let caught = false;
  /** The same of the last tap, which is settled after the next finger may have come down. */
  let tapCaught = false;
  /** How far the fingers have zoomed out in this touch, as a natural log, limit or not. */
  let zoomedOut = 0;
  let draggedSincePinch = 0;
  /** How far this touch has moved the line, each way. */
  let moved = { travel: 0, slide: 0, pinch: 0 };
  let away = false;
  let shownCaption = "";
  let shownAge = 0;
  let revealed = false;
  let frameId = 0;
  let lastFrame: number | null = null;
  let lastNow: Moment | null = null;
  /** The last moments of a flight or a return cannot be seen, and a finger then is not there to stop it. */
  let seemsStill = true;
  /** The zoom at the last frame. */
  let lastZoom = gaze.secPerPx;

  const present = (): Moment => fromUnixMs(Date.now());
  /** In px per ms, whether it travels or zooms. */
  const speedOf = ({ pxPerMs, zoomPerMs, perE }: NonNullable<typeof glide>) => Math.max(Math.abs(pxPerMs), Math.abs(zoomPerMs) * perE);

  function returnToNow() {
    glide = going = found = null;
    // The second tap on "double-tap to return" asks for what the first began.
    returning ??= startReturn(gaze, present(), calm.matches);
  }

  function goTo(to: Gaze) {
    glide = found = null;
    returning = null;
    if (calm.matches) gaze = to;
    else going = { from: gaze, to, t: 0 };
  }

  function zoomBy(factor: number, fromX: number, toX: number) {
    gaze = pinchZoom(gaze, factor, fromX, toX, present(), width);
  }

  /**
   * All the way out should show all of time, and a pinch beside the dot leaves part of it off the
   * screen. So a pinch or a slide outward that ends there is followed by the return, and a wobble is not.
   */
  function gatherIfAllTheWayOut() {
    if (zoomedOut > GATHER_FROM && isWidest(gaze, present(), width)) returnToNow();
  }

  /** The line as it is drawn: on its way from where a correction found it, while the finger moves the gaze itself. */
  function shown(): Gaze {
    if (!givingBack) return gaze;
    const { px, zoom, t } = givingBack;
    const left = 1 - t * t * (3 - 2 * t);
    return travel({ ...gaze, secPerPx: gaze.secPerPx * zoom ** left }, px * left);
  }

  function correct(change: () => void) {
    const from = shown();
    change();
    const px = diffSeconds(from.offset, gaze.offset) / from.secPerPx;
    givingBack = calm.matches ? null : { px, zoom: from.secPerPx / gaze.secPerPx, t: 0 };
  }

  function goBack() {
    if (found && lastNow) gaze = rest(found.gaze, found.now, lastNow, things.holds());
  }

  const gestures = createGestures({
    onTouch(at) {
      caught = glide !== null || ((returning !== null || going !== null) && !seemsStill);
      glide = null;
      slid = false;
      // A return or a flight goes on under the finger until it is a drag, so there is nothing to go back to.
      found = returning || going || !lastNow ? null : { gaze, now: lastNow };
      if (at && !caught) things.touch(at.x, at.y);
      else things.untouch();
    },
    onLift: () => things.untouch(),
    // Not on touch: the second tap on "double-tap to return" would stop the return the first began.
    onGrab() {
      things.untouch();
      returning = null;
      going = null;
      zoomedOut = 0;
      moved = { travel: 0, slide: 0, pinch: 0 };
      if (lastNow) found ??= { gaze, now: lastNow };
      if (textDown) textMoved = true;
    },
    onDrag(dx) {
      if (!returning) gaze = travel(gaze, -dx);
      draggedSincePinch += dx;
      moved.travel += dx;
      if (Math.abs(draggedSincePinch) > DRAG_ON_PX) zoomedOut = 0;
    },
    onSlideStart(turned) {
      if (!turned) correct(goBack);
      ({ x: slideX, zoom: pinchZoom } = thumbHolds(gaze, present(), width));
      slid = true;
      // What it moved sideways first was given back.
      if (!turned) moved.travel = 0;
    },
    onSlideUndone(dx) {
      correct(() => {
        goBack();
        gaze = travel(gaze, -dx);
      });
      zoomedOut = 0;
      slid = false;
      moved = { travel: dx, slide: 0, pinch: 0 };
    },
    onSlide(by) {
      zoomBy(Math.exp(by * way), slideX, slideX);
      zoomedOut += by * way;
      draggedSincePinch = 0;
      moved.slide += by;
    },
    onPinchStart(x) {
      pinchZoom = zoomFrom(gaze, x, present(), width);
    },
    onPinch(factor, fromX, toX) {
      zoomBy(factor, fromX, toX);
      zoomedOut += Math.log(factor);
      draggedSincePinch = 0;
      moved.pinch += Math.log(factor);
    },
    onRelease({ pxPerMs, zoomPerMs, x }) {
      const next = x === null
        ? { pxPerMs, zoomPerMs: zoomPerMs * way, x: slideX, perE: SLOW_SLIDE_PX, ms: SLIDE_GLIDE_MS }
        : { pxPerMs, zoomPerMs, x, perE: PINCH_PX, ms: GLIDE_MS };
      if (GLIDE_MS > 0 && speedOf(next) > GLIDE_FROM && !calm.matches) glide = next;
      gatherIfAllTheWayOut();
      if (Math.abs(moved.travel) > TRAVELED_PX) events.onMoved("travel");
      if (Math.abs(moved.slide) > ZOOMED) events.onMoved("slide");
      if (Math.abs(moved.pinch) > ZOOMED) events.onMoved("pinch");
    },
    onTaken() {
      if (slid) goBack();
    },
    onFirstTap(x, y) {
      tapCaught = caught;
      return !tapCaught && things.press(x, y);
    },
    onTap(x) {
      if (!tapCaught) things.tap(x);
    },
    onDoubleTap: returnToNow,
    onAlone: () => things.alone(),
    onSettled: () => things.settled(),
    mayTakeBack: () => things.mayTakeBack(),
    onTakenBack() {
      const back = things.takeBack();
      // It may be on its way to what the first tap began, and closer in or further out. The return keeps the zoom they had.
      if (back) correct(() => {
        going = null;
        gaze = back;
      });
      returnToNow();
    },
    // A finger that came down to stop the line is not pointing at anything.
    onHold: (x, y) => !caught && things.hold(x, y),
    onHoldMove: (x, y) => things.holdMove(x, y),
    onHoldEnd: () => things.holdEnd(),
    onHoldCancel: () => things.holdCancel(),
  });

  function move(elapsed: number) {
    const was = gaze;
    if (givingBack && (givingBack.t += elapsed / GIVE_BACK_MS) >= 1) givingBack = null;
    // A journey crosses powers of ten in a few frames, and the clouds of each would flash by.
    const rate = elapsed > 0 ? Math.abs(Math.log(gaze.secPerPx / lastZoom)) / elapsed : 0;
    lastZoom = gaze.secPerPx;
    const rushing = returning?.by === "journey" || (slid && rate > RUSH);
    clouds += ((rushing ? 0 : 1) - clouds) * (1 - Math.exp(-elapsed / CLOUDS_MS));
    if (returning) {
      const step = stepReturn(returning, gaze, elapsed, present());
      gaze = step.gaze;
      returning = step.next;
    } else if (going) {
      going.t = Math.min(1, going.t + elapsed / FLIGHT_MS);
      gaze = flight(going.from, going.to, going.t * going.t * (3 - 2 * going.t));
      if (going.t === 1) going = null;
    } else if (glide) {
      const { pxPerMs, zoomPerMs, x } = glide;
      const keep = Math.exp(-elapsed / glide.ms);
      const ms = glide.ms * (1 - keep); // the speed's integral over this frame
      if (pxPerMs) gaze = travel(gaze, -pxPerMs * ms);
      if (zoomPerMs) zoomBy(Math.exp(zoomPerMs * ms), x, x);
      glide = { ...glide, pxPerMs: pxPerMs * keep, zoomPerMs: zoomPerMs * keep };
      if (speedOf(glide) < GLIDE_TO) glide = null;
      if (zoomPerMs) gatherIfAllTheWayOut();
    }
    seemsStill = returning?.by !== "dissolve" && looksStill(was, gaze, elapsed);
  }

  /** Leaves this much of what is drawn. */
  function fadeTo(strength: number) {
    if (strength >= 1) return;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = 1 - strength;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  function render() {
    const now = present();
    const holds = things.holds();
    if (lastNow && (!returning || returning.by === "dissolve")) gaze = rest(gaze, lastNow, now, holds);
    // The clock runs during a flight too, and near the Big Bang its ends are times and not distances from now.
    if (lastNow && going) going = { ...going, from: rest(going.from, lastNow, now, holds), to: rest(going.to, lastNow, now, holds) };
    lastNow = now;
    gaze = limit(gaze, now, width);
    const view = viewOf(givingBack ? limit(shown(), now, width) : gaze, now, width);
    const beginning = draw(ctx, { view, now, height, zone: deviceZone, locale, fontFamily, shape, ms: performance.now(), calm: calm.matches, clouds, words: things.rulerWords(height) });
    things.draw(ctx, view, now, height, beginning);
    fadeTo(strengthOf(returning));

    const isAway = Math.abs(pxFromNow(gaze)) > AT_PRESENT_PX;
    // A px or two beside now may be another day, far out. As long as this is the present, it says so.
    const text = caption(isAway ? view.center : now, view.secPerPx, deviceZone, locale, now);
    if (text !== shownCaption) events.onCaption((shownCaption = text));
    const age = ageAt(view.center, view.secPerPx);
    if (age || shownAge > 0) events.onAge(age?.name ?? "", (shownAge = age?.strength ?? 0));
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
      gestures.takenAway();
      sound.sleep();
    } else {
      player.wake();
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

  function onDown(this: HTMLElement, e: PointerEvent) {
    try {
      this.setPointerCapture(e.pointerId);
    } catch {
      // The finger is already gone. The gesture still works, up to the edge of the canvas.
    }
    // A mouse's other buttons are the computer's own.
    if (e.button > 0 || (e.pointerType === "mouse" && e.ctrlKey)) return;
    // The first finger of a new touch. If the phone never said the last ones lifted, they have.
    if (e.isPrimary) gestures.letGo();
    const phones = e.clientY < PHONES_PX || e.clientY > window.innerHeight - PHONES_PX;
    const mayZoom = !phones && !events.scrolls(e.clientY);
    textDown = this === returnText;
    textMoved = false;
    gestures.down(e.pointerId, e.clientX, e.clientY, e.timeStamp, mayZoom, textDown);
  }
  for (const surface of [canvas, returnText]) {
    surface.addEventListener("pointerdown", onDown, { signal });
    surface.addEventListener("pointermove", (e) => gestures.move(e.pointerId, e.clientX, e.clientY, e.timeStamp), { signal });
    surface.addEventListener("pointerup", (e) => gestures.up(e.pointerId, e.timeStamp), { signal });
    surface.addEventListener("pointercancel", (e) => gestures.cancel(e.pointerId), { signal });
  }
  // A phone makes a click of a tap, after it. That would take the caret from what the tap opened, and with it the keyboard,
  // or press what has come to stand there. A mouse takes the caret as it goes down.
  for (const type of ["touchend", "mousedown"] as const) {
    canvas.addEventListener(type, (e) => {
      if (e.cancelable && gestures.isQuiet()) e.preventDefault();
    }, { signal, passive: false });
  }
  // A drag that lifts on the text again is no tap on it.
  returnText.addEventListener("click", (e) => {
    if (textMoved && e.detail > 0) e.stopPropagation();
  }, { signal });
  const wheeled = { travel: 0, slide: 0 };
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    returning = null;
    glide = going = null;
    pinchZoom = zoom;
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
      zoomBy(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientX);
      wheeled.slide += e.deltaY * 0.0015;
    } else {
      gaze = travel(gaze, e.deltaX);
      wheeled.travel += e.deltaX;
    }
    for (const [how, enough] of [["travel", TRAVELED_PX], ["slide", ZOOMED]] as const) {
      if (Math.abs(wheeled[how]) <= enough) continue;
      wheeled[how] = 0;
      events.onMoved(how);
    }
  }, { signal, passive: false });

  // A finger going down does not count as permission to play sound on a phone. Lifting it does.
  for (const type of ["pointerdown", "pointerup", "click"] as const) {
    // Before anything else hears of it, so that this very touch can sound.
    document.addEventListener(type, player.unlock, { signal, capture: true });
  }
  document.addEventListener("visibilitychange", run, { signal });
  window.addEventListener("pageshow", run, { signal });

  const sizes = new ResizeObserver(fit);
  sizes.observe(canvas);
  run();

  return {
    returnToNow,
    goTo,
    stay() {
      going = null;
    },
    heading: () => going?.to ?? (returning ? endOf(returning, gaze) : gaze),
    setSoundOn: sound.setOn,
    reveal() {
      revealed = true;
    },
    stop() {
      cancelAnimationFrame(frameId);
      sizes.disconnect();
      listening.abort();
      gestures.stop();
      sound.sleep();
    },
  };
}
