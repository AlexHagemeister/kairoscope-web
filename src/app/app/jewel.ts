// The app's one sound: a clean tap on a jewel, as inside a watch. The tick of every second is it, and so are the
// clicks of the disc, each at its own pitch. Alex chose it by ear (DESIGN.md, "The jewel").

const RATE = 48_000;
/** What rings when it is struck: hertz, how loud, and how many ms it takes to fade. */
const JEWEL = [[6900, 1, 2.2], [9800, 0.55, 1.3], [12300, 0.25, 0.7]] as const;
const LEVEL = 0.005;

/** In semitones from how it was made. Every pitch is as strong as the others. */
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

export function jewelIn(audio: BaseAudioContext, semitones: number): AudioBuffer {
  const samples = jewel(semitones);
  const buffer = audio.createBuffer(1, samples.length, RATE);
  buffer.getChannelData(0).set(samples);
  return buffer;
}
