// A click for every mark that goes by: one clean tap on a jewel, as inside a watch. The widest ring is the
// lowest and each finer one is higher, so a finger hears how fine a ring is. It follows the app's own mute.

import { recall } from "../../line/memory";

const RATE = 48_000;
/** Two are never closer than a crown's teeth. */
const GAP = 0.024;
/** What rings when it is struck: hertz, how loud, and how many ms it takes to fade. */
const JEWEL = [[6900, 1, 2.2], [9800, 0.55, 1.3], [12300, 0.25, 0.7]] as const;
/** Semitones, from the widest ring to the finest. */
const PITCHES = [-4, -2, 0, 2, 4];
const LEVEL = 0.005;

/** Every pitch is as strong as the others. */
export function jewel(semitones: number): Float32Array {
  const out = new Float64Array(RATE * 0.03);
  for (const [hz, loud, fade] of JEWEL) {
    const w = (2 * Math.PI * hz * 2 ** (semitones / 12)) / RATE;
    for (let i = 0; i < out.length; i++) out[i] += loud * Math.sin(w * i) * Math.exp((-i * 1000) / (fade * RATE)) * Math.min(1, i / 5);
  }
  // The moment of touching: a breath of noise with everything low taken out.
  let seed = 2207364822;
  let [a, b] = [0, 0];
  for (let i = 0; i < RATE * 0.004; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const x = seed / 2 ** 31 - 1;
    out[i] += 0.075 * (x - 2 * a + b) * Math.exp(-i / (RATE * 0.00045));
    [b, a] = [a, x];
  }
  const gain = LEVEL / Math.sqrt(out.reduce((sum, x) => sum + x * x, 0) / (RATE * 0.06));
  return Float32Array.from(out, (x) => x * gain);
}

export function createClicks() {
  let audio: AudioContext | null = null;
  let buffers: AudioBuffer[] = [];
  let last = -Infinity;
  return {
    /** Call from a touch: a phone only lets sound start there. */
    unlock() {
      if (recall("sound-off")) return;
      try {
        if (!audio) {
          const made = (audio = new AudioContext({ latencyHint: "interactive" }));
          buffers = PITCHES.map((semitones) => {
            const samples = jewel(semitones);
            const buffer = made.createBuffer(1, samples.length, RATE);
            buffer.getChannelData(0).set(samples);
            return buffer;
          });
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
