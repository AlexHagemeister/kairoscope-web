// The present's heartbeat: one tap on the jewel on every whole second, at every zoom (DESIGN.md, "Sound"). When
// audio cannot start, there is silence and no error.

import { jewelIn } from "../jewel";

/** Semitones. The lowest of the disc's. */
const PITCH = -4;
/** Seconds of notice. Without it a busy phone starts it late, and cuts off how it begins. */
const AHEAD = 0.01;
/** Seconds of swell whenever ticking starts, or starts again. */
const SWELL = 4;

export interface Sound {
  /** Call every frame with the time of day in seconds. Ticks when a new second begins. */
  frame(sec: number): void;
  /** Call from a touch: a phone only lets sound start there. */
  unlock(): void;
  setOn(on: boolean): void;
  /** The screen went away. */
  sleep(): void;
  wake(): void;
  close(): void;
}

export function createSound(): Sound {
  let audio: AudioContext | null = null;
  let jewel: AudioBuffer | null = null;
  let on = true;
  let lastBeat: number | null = null;
  let since: number | null = null; // audio time when ticking started

  function silence() {
    lastBeat = null;
    since = null;
  }

  function resume() {
    // Asked even when it says "running": the suspend from sleep() may still be on its way. Safari says
    // "interrupted" after a call or a locked screen. A phone may refuse outside a touch, and the next
    // touch tries again.
    audio?.resume().catch(() => {});
  }

  function tick(audio: AudioContext, volume: number) {
    const [source, gain] = [audio.createBufferSource(), audio.createGain()];
    source.buffer = jewel ??= jewelIn(audio, PITCH);
    gain.gain.value = volume;
    source.connect(gain).connect(audio.destination);
    source.start(audio.currentTime + AHEAD);
  }

  return {
    frame(sec) {
      if (!on || audio?.state !== "running") return silence();
      since ??= audio.currentTime;
      const swell = Math.min(1, (audio.currentTime - since) / SWELL);
      const beat = Math.floor(sec);
      if (lastBeat !== null && beat !== lastBeat) tick(audio, swell);
      lastBeat = beat;
    },
    unlock() {
      if (!audio) {
        try {
          audio = new AudioContext();
        } catch {
          return;
        }
      }
      resume();
    },
    setOn(next) {
      on = next;
      silence();
    },
    sleep() {
      silence();
      audio?.suspend().catch(() => {});
    },
    wake: resume,
    close() {
      audio?.close().catch(() => {});
      audio = null;
    },
  };
}
