"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Help } from "./help";
import { startInstrument, type Instrument } from "./instrument";
import { Intro } from "./intro";
import styles from "./line.module.css";
import { recall, remember } from "./memory";
import { HELP_TITLE } from "./words";

const never = () => () => {};

/**
 * The line, full screen. Nothing of it comes from the server: the server and the phone write dates
 * differently, and only the phone knows whether it has seen the intro.
 * `children` are controls that belong on the line's screen and are not the line's own.
 */
export function Line({ children }: { children?: ReactNode }) {
  const onPhone = useSyncExternalStore(never, () => true, () => false);
  return onPhone ? <Screen>{children}</Screen> : null;
}

function Screen({ children }: { children?: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const captionText = useRef<HTMLSpanElement>(null);
  const ageText = useRef<HTMLParagraphElement>(null);
  const instrument = useRef<Instrument | null>(null);
  const [introGone, setIntroGone] = useState(false);
  const [away, setAway] = useState(false);
  const [soundOn, setSoundOn] = useState(() => !recall("sound-off"));
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    if (!canvas.current) return;
    const started = startInstrument(canvas.current, {
      // Straight to the page: it changes as often as every frame while you travel.
      onCaption: (text) => {
        if (captionText.current) captionText.current.textContent = text;
      },
      onAge: (name, strength) => {
        if (!ageText.current) return;
        if (name && ageText.current.textContent !== name) ageText.current.textContent = name;
        ageText.current.style.opacity = String(strength);
      },
      onAway: setAway,
    });
    instrument.current = started;
    return () => {
      started?.stop();
      instrument.current = null;
    };
  }, []);

  useEffect(() => instrument.current?.setSoundOn(soundOn), [soundOn]);
  useEffect(() => {
    if (introGone) instrument.current?.reveal();
  }, [introGone]);

  const onIntroGone = useCallback(() => setIntroGone(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);

  function toggleSound() {
    remember("sound-off", soundOn);
    setSoundOn(!soundOn);
  }

  return (
    <div className={styles.screen}>
      <canvas ref={canvas} className={styles.stage} aria-hidden="true" />
      <header className={styles.header}>
        <h1 className={styles.wordmark}>Kairoscope</h1>
        <p className={styles.caption}>
          <span ref={captionText} />
        </p>
        <p ref={ageText} className={styles.age} />
      </header>

      {/* Out of reach behind the intro, for a keyboard or VoiceOver too. */}
      <div inert={!introGone}>
        {/* One row, one thing to do next: how to move at the present, how to return away from it. */}
        <button
          type="button"
          className={`${styles.chip} ${styles.return} ${away ? styles.visible : ""}`}
          inert={!away}
          onClick={() => instrument.current?.returnToNow()}
        >
          <span>double-tap to return</span> <span>to the present moment</span>
        </button>
        <p className={`${styles.hint} ${away ? styles.gone : ""}`}>
          <span>Pinch to zoom</span>
          <span className={styles.separator}> · </span>
          <span>drag to travel</span>
        </p>

        <button
          type="button"
          className={`${styles.chip} ${styles.sound} ${soundOn ? "" : styles.muted}`}
          aria-label={soundOn ? "mute ticking sound" : "unmute ticking sound"}
          onClick={toggleSound}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M11.5 6.5 8 9.5H5.5v5H8l3.5 3v-11z" />
            <path className={styles.wave} d="M14.5 9.8a3.6 3.6 0 0 1 0 4.4" />
            <path className={styles.wave} d="M16.8 7.8a6.6 6.6 0 0 1 0 8.4" />
            <line className={styles.slash} x1="5" y1="5" x2="20" y2="19" />
          </svg>
        </button>
        <button
          type="button"
          className={`${styles.chip} ${styles.helpChip}`}
          aria-label={HELP_TITLE.toLowerCase()}
          aria-expanded={helpOpen}
          onClick={() => setHelpOpen(true)}
        >
          ?
        </button>
        {children}
      </div>
      <Help open={helpOpen} onClose={closeHelp} />
      {!introGone && <Intro onGone={onIntroGone} />}
    </div>
  );
}
