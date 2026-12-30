// The present's heartbeat: one tap on the jewel on every whole second, at every zoom (DESIGN.md, "Sound").

import { player } from "../player";

/** Semitones. The lowest of the disc's. */
const PITCH = -4;
/** Seconds of notice. Without it a busy phone starts it late, and cuts off how it begins. */
const AHEAD = 0.01;
/** Seconds of swell whenever ticking starts, or starts again. */
const SWELL = 4;

export interface Sound {
  /** Call every frame with the time of day in seconds. Ticks when a new second begins. */
  frame(sec: number): void;
  setOn(on: boolean): void;
  /** The screen went away. */
  sleep(): void;
}

export function createSound(): Sound {
  let on = true;
  let lastBeat: number | null = null;
  let since: number | null = null; // audio time when ticking started

  function silence() {
    lastBeat = null;
    since = null;
  }

  return {
    frame(sec) {
      const time = player.time();
      if (!on || time === null) return silence();
      since ??= time;
      const swell = Math.min(1, (time - since) / SWELL);
      const beat = Math.floor(sec);
      if (lastBeat !== null && beat !== lastBeat) player.at(time + AHEAD, PITCH, swell);
      lastBeat = beat;
    },
    setOn(next) {
      on = next;
      silence();
    },
    sleep() {
      silence();
      player.sleep();
    },
  };
}
