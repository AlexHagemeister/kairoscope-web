// A click for every mark that goes by, in the voice of the app's tick (line/sound.ts): the same noise
// through its band, cut short. It follows the app's own mute.

import { recall } from "../../line/memory";

const RATE = 48_000;
/** Two are never closer than a crown's teeth. */
const GAP = 0.024;
type Part = [late: number, band: number, q: number, low: number, attackMs: number, decayMs: number, peak: number];
const TICK: Part[] = [[0, 1450, 4.5, 2300, 3, 26, 0.17]];
// The other two are for his ear: ?click=2 and ?click=3. To remove them, delete this and `chosen`.
const OTHERS: Part[][] = [
  [[0, 3100, 3.2, 5200, 0.8, 9, 0.048], [0.0085, 1750, 4.5, 2800, 1.5, 17, 0.075]],
  [[0, 720, 3.6, 1300, 4, 38, 0.17]],
];
const chosen = () => OTHERS[Number(new URLSearchParams(location.search).get("click")) - 2] ?? TICK;

function filtered(samples: Float64Array, kind: "band" | "low", hz: number, q = 0): Float64Array {
  const w = (2 * Math.PI * hz) / RATE;
  const c = Math.cos(w);
  const alpha = Math.sin(w) / (2 * (kind === "low" ? 1.06 : q));
  const [b0, b1, b2] = kind === "low" ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [alpha, 0, -alpha];
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return samples.map((x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - alpha) * y2) / (1 + alpha);
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  });
}
function made(parts: Part[]): Float32Array {
  const out = new Float32Array(RATE * 0.06);
  for (const [late, band, q, low, attack, decay, peak] of parts) {
    let seed = 20261227;
    const noise = Float64Array.from(out, () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 31 - 1);
    const tone = filtered(filtered(noise, "band", band, q), "low", low);
    const [from, up, down] = [Math.round(late * RATE), (attack * RATE) / 1000, (decay * RATE) / 1000];
    for (let i = 0; i + from < out.length && i < up + down; i++) out[i + from] += tone[i] * (i < up ? 0.0001 * (peak / 0.0001) ** (i / up) : peak * (0.0001 / peak) ** ((i - up) / down));
  }
  return out;
}

export function createClicks() {
  let audio: AudioContext | null = null;
  let buffer: AudioBuffer | null = null;
  let last = -Infinity;
  return {
    /** Call from a touch: a phone only lets sound start there. */
    unlock() {
      if (recall("sound-off")) return;
      try {
        if (!audio) {
          audio = new AudioContext({ latencyHint: "interactive" });
          const samples = made(chosen());
          buffer = audio.createBuffer(1, samples.length, RATE);
          buffer.getChannelData(0).set(samples);
        }
        audio.resume().catch(() => {});
      } catch {
        // Then it turns in silence.
      }
    },
    /** `late` is in seconds. One that would lag behind the hand is left out. */
    click(loud: number, late: number) {
      if (audio?.state !== "running") return;
      const t = Math.max(audio.currentTime + 0.006 + late, last + GAP);
      if (t - audio.currentTime > 0.07) return;
      // A fast run is softer, so it purrs.
      const apart = Math.max(0, Math.min(1, (t - last - GAP) / 0.08));
      last = t;
      const [source, gain] = [audio.createBufferSource(), audio.createGain()];
      source.buffer = buffer;
      gain.gain.value = loud * (0.55 + 0.45 * apart);
      source.connect(gain).connect(audio.destination);
      source.start(t);
    },
    close: () => void audio?.close().catch(() => {}),
  };
}
