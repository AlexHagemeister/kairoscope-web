// What the web's line asks of a browser, as much as it needs. Imported first, before anything that asks.

import { Drawing } from "./recorder";

interface Timer { at: number; run: () => void }
const timers = new Map<number, Timer>();
let ids = 0;
let frames: ((time: number) => void)[] = [];
const resized: (() => void)[] = [];
const heard = new Map<string, (() => void)[]>();

/** Runs what is due, and then one frame. Swift calls it once for each frame of the screen. */
export function tick(time: number) {
  for (const [id, { at, run }] of [...timers].sort(([, a], [, b]) => a.at - b.at)) {
    if (at > time || !timers.delete(id)) continue;
    run();
  }
  const due = frames;
  frames = [];
  for (const run of due) run(time);
}
export const resize = () => resized.forEach((run) => run());
/** The app left the screen, or came back. */
export function hide(isHidden: boolean) {
  page.hidden = isHidden;
  for (const run of heard.get("visibilitychange") ?? []) run();
}

/** Whether the phone asks for less motion. */
export const motion = { matches: false };
const listen = (type: string, hear: () => void) => void heard.set(type, [...(heard.get(type) ?? []), hear]);
const page = {
  hidden: false,
  createElement: () => new Drawing(),
  addEventListener: listen,
  removeEventListener() {},
  fonts: { load: () => Promise.resolve([]) },
};
/** The line is drawn in points, and Swift makes them px. */
export const screen = { devicePixelRatio: 1, innerWidth: 0, innerHeight: 0, addEventListener: listen };

Object.assign(globalThis, {
  document: page,
  window: screen,
  performance: { now: () => native.clock() },
  location: { search: "" },
  URLSearchParams: class { get() { return null; } },
  AbortController: class { signal = undefined; abort() {} },
  ResizeObserver: class {
    constructor(run: () => void) { resized.push(run); }
    observe() {}
    disconnect() {}
  },
  matchMedia: () => motion,
  getComputedStyle: () => ({ fontFamily: "Jost" }),
  setTimeout(run: () => void, ms = 0) {
    timers.set(++ids, { at: native.clock() + ms, run });
    return ids;
  },
  clearTimeout: (id: number) => void timers.delete(id),
  requestAnimationFrame: (run: (time: number) => void) => frames.push(run),
  // The line only ever has one waiting.
  cancelAnimationFrame: () => void (frames = []),
  console: { log: (...all: unknown[]) => native.log(all.join(" ")), warn: (...all: unknown[]) => native.log(all.join(" ")), error: (...all: unknown[]) => native.log(all.join(" ")) },
});
