// A click for every mark that goes by: the jewel, lowest on the widest ring and higher on each finer one, so
// a finger hears how fine a ring is. The app's mute is for the ticking and leaves it alone.

import { jewelIn } from "../../jewel";

/** Two are never closer than a crown's teeth. */
const GAP = 0.024;
/** Semitones, from the widest ring to the finest. */
const PITCHES = [-4, -2, 0, 2, 4];

export function createClicks() {
  let audio: AudioContext | null = null;
  let buffers: AudioBuffer[] = [];
  let last = -Infinity;
  return {
    /** Call from a touch: a phone only lets sound start there. */
    unlock() {
      try {
        if (!audio) {
          const made = (audio = new AudioContext({ latencyHint: "interactive" }));
          buffers = PITCHES.map((semitones) => jewelIn(made, semitones));
        }
        audio.resume().catch(() => {});
      } catch {
        // Then it turns in silence.
      }
    },
    /** `ring` counts from the widest, and `late` is in seconds. One that would lag behind the hand is left out. */
    click(ring: number, loud: number, late: number) {
      if (audio?.state !== "running") return;
      const t = Math.max(audio.currentTime + 0.006 + late, last + GAP);
      if (t - audio.currentTime > 0.07) return;
      // A fast run is softer, so it purrs.
      const apart = Math.max(0, Math.min(1, (t - last - GAP) / 0.08));
      last = t;
      const [source, gain] = [audio.createBufferSource(), audio.createGain()];
      source.buffer = buffers[ring];
      gain.gain.value = loud * (0.55 + 0.45 * apart);
      source.connect(gain).connect(audio.destination);
      source.start(t);
    },
    close: () => void audio?.close().catch(() => {}),
  };
}
