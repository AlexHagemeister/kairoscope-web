// The present's heartbeat: one soft tick on every whole second, at every zoom. Alex tuned every
// number here by ear (DESIGN.md, "Sound"). When audio cannot start, there is silence and no error.

const PEAK = 0.16;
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
  let noise: AudioBuffer | null = null;
  let on = true;
  let lastBeat: number | null = null;
  let since: number | null = null; // audio time when ticking started

  function silence() {
    lastBeat = null;
    since = null;
  }

  function resume() {
    // Also covers "interrupted", which Safari reports after a call or a locked screen. A phone may
    // refuse outside a touch, and the next touch tries again.
    if (audio && audio.state !== "running" && audio.state !== "closed") audio.resume().catch(() => {});
  }

  function tick(audio: AudioContext, volume: number) {
    const t = audio.currentTime;
    if (!noise) {
      noise = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.12), audio.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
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
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.022);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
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
      if (!on) return;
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
      if (audio?.state === "running") audio.suspend().catch(() => {});
    },
    wake: resume,
    close() {
      audio?.close().catch(() => {});
      audio = null;
    },
  };
}
