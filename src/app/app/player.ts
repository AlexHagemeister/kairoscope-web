// Plays the jewel, for all of the app: the tick of every second, the marks that go by under a finger, and what a
// touch begins. There is one, since a phone starts each sound output late and may refuse a second. When it cannot
// start there is silence and no error. Muting the ticking is the tick's own affair (line/sound.ts).

import { jewelIn } from "./jewel";

/** Two clicks are never closer than a crown's teeth. */
const GAP = 0.024;
/** Seconds of notice, or a busy phone cuts off how a sound begins. */
const SOON = 0.006;
/** What a touch begins sounds as the jewel was made: over the tick, and amid the disc's rings. */
const TOUCH_PITCH = 0;
/** The first touch of a visit is what lets sound start. What it began still sounds if that takes no longer than this. */
const PATIENCE_MS = 150;

let audio: AudioContext | null = null;
const buffers = new Map<number, AudioBuffer>();
let last = -Infinity;

function play(on: AudioContext, semitones: number, volume: number, at: number) {
  let buffer = buffers.get(semitones);
  if (!buffer) buffers.set(semitones, (buffer = jewelIn(on, semitones)));
  const [source, gain] = [on.createBufferSource(), on.createGain()];
  source.buffer = buffer;
  gain.gain.value = volume;
  source.connect(gain).connect(on.destination);
  source.start(at);
}

export const player = {
  /** Call from a touch: a phone only lets sound start there. */
  unlock() {
    try {
      audio ??= new AudioContext({ latencyHint: "interactive" });
    } catch {
      return;
    }
    player.wake();
  },
  /**
   * Asked even when it says "running": the suspend from sleep() may still be on its way. Safari says "interrupted"
   * after a call or a locked screen. A phone may refuse outside a touch, and the next touch tries again.
   */
  wake: () => void audio?.resume().catch(() => {}),
  /** The screen went away. */
  sleep: () => void audio?.suspend().catch(() => {}),
  /** The clock sound is scheduled by, or null while none can be heard. */
  time: () => (audio?.state === "running" ? audio.currentTime : null),
  /** At exactly that time, whatever else sounds. */
  at(time: number, semitones: number, volume: number) {
    if (audio?.state === "running") play(audio, semitones, volume, time);
  },
  /** A mark goes by. `late` is in seconds. One that would lag behind the hand is left out. */
  click(semitones: number, loud: number, late = 0) {
    if (audio?.state !== "running") return;
    const before = last;
    const t = Math.max(audio.currentTime + SOON + late, before + GAP);
    if (t - audio.currentTime > 0.07) return;
    last = t;
    // A fast run is softer, so it purrs.
    play(audio, semitones, loud * (0.55 + 0.45 * Math.max(0, Math.min(1, (t - before - GAP) / 0.08))), t);
  },
  /** A touch began something. Call from that touch. It is as loud after a run of clicks as alone. */
  touch() {
    player.unlock();
    if (!audio) return;
    const on = audio;
    const sound = () => play(on, TOUCH_PITCH, 1, (last = Math.max(on.currentTime + SOON, last + GAP)));
    if (on.state === "running") return sound();
    const asked = performance.now();
    on.resume().then(() => performance.now() - asked < PATIENCE_MS && sound()).catch(() => {});
  },
};
