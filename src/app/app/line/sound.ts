// The present's heartbeat: one soft tick on every whole second, at every zoom. Alex tuned every
// number here by ear (DESIGN.md, "Sound"). When audio cannot start, there is silence and no error.

const PEAK = 0.213;
/** Seconds from silence to the peak. It was 22 ms until Alex chose this one. */
const ATTACK = 0.014;
const DECAY = 0.068;
/** Seconds of notice. Without it a busy phone starts the noise late, partway up the curve, and that tick is louder. */
const AHEAD = 0.01;
/** Seconds of swell whenever ticking starts, or starts again. */
const SWELL = 4;

/** One rate everywhere, so that it is one sound everywhere. The browser fits it to the phone's own. */
const NOISE_RATE = 48_000;
/** The same noise every time, since each draw is a slightly different tick, and this is the one Alex chose. */
function chosenNoise(audio: BaseAudioContext): AudioBuffer {
  const noise = audio.createBuffer(1, NOISE_RATE * 0.12, NOISE_RATE);
  const samples = noise.getChannelData(0);
  let seed = 20261227;
  for (let i = 0; i < samples.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    samples[i] = seed / 2 ** 31 - 1;
  }
  return noise;
}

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
  let noise: AudioBuffer | null = null;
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
    const t = audio.currentTime + AHEAD;
    noise ??= chosenNoise(audio);
    const source = audio.createBufferSource();
    source.buffer = noise;
    const band = audio.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1450;
    band.Q.value = 4.5;
    const low = audio.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 2300;
    low.Q.value = 0.5;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + ATTACK);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + ATTACK + DECAY);
    source.connect(band).connect(low).connect(gain).connect(audio.destination);
    source.start(t);
    source.stop(t + 0.12);
  }

  return {
    frame(sec) {
      if (!on || audio?.state !== "running") return silence();
      since ??= audio.currentTime;
      const swell = Math.min(1, (audio.currentTime - since) / SWELL);
      const beat = Math.floor(sec);
      // A ramp to zero is an error in Web Audio, so the first tick waits for the swell to begin.
      if (lastBeat !== null && beat !== lastBeat && swell > 0) tick(audio, PEAK * swell);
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
