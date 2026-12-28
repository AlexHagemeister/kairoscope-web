import { useEffect, useRef, useState } from "react";
import styles from "./line.module.css";
import { recall, remember } from "./memory";
import { INTRO_CARDS } from "./words";

// Four dissolving cards on black, then the line fades in already running (DESIGN.md, "The intro").
// They play once on each device. After that the black simply lifts.

const FADE = 1000;
const GAP = 250;
/** The word sits alone for this long, then its meaning blooms in. */
const LAG = 1000;
const BLOOM = 2200;
/** Matches the cover's fade in the stylesheet, and a little more. */
const LIFT = 1700;
/** By then the line can be seen. */
const SEEN = 120;
/** A finger that was tapping through the cards may tap once more, and it means the cards. */
const STILL_TAPPING = 600;
/** Fonts are ours and come with the page, so this only matters when the network fails. */
const LONGEST_FONT_WAIT = 1500;

type Step =
  | { at: "waiting" | "lifting" }
  /** Set is one hidden frame, so that the next card has something to fade in from. */
  | { at: "set" | "showing" | "dissolving"; card: number };

const after = (card: number): Step =>
  card + 1 < INTRO_CARDS.length ? { at: "set", card: card + 1 } : { at: "lifting" };

/** The page's fonts, and the four the cards use, which are not on the page until a card needs them. */
async function fontsLoaded(cards: HTMLElement | null) {
  const family = cards ? getComputedStyle(cards).fontFamily : "serif";
  const faces = ["300", "600", "italic 300", "italic 600"].map((face) => document.fonts.load(`${face} 20px ${family}`));
  await Promise.allSettled([...faces, document.fonts.ready]);
}

/** `onSeen` once the line shows through, and what is on it can be used. */
export function Intro({ onSeen, onGone }: { onSeen(): void; onGone(): void }) {
  const [step, setStep] = useState<Step>({ at: "waiting" });
  const cover = useRef<HTMLDivElement>(null);
  const tapped = useRef(-Infinity);

  useEffect(() => {
    const wait = (ms: number, next: () => void) => {
      const timer = setTimeout(next, ms);
      return () => clearTimeout(timer);
    };
    // Laying the page out starts the fonts loading, and gives a card its hidden state to fade from.
    void cover.current?.offsetWidth;

    switch (step.at) {
      case "waiting": {
        let gone = false;
        const begin = () => {
          if (!gone) setStep(recall("intro-seen") ? { at: "lifting" } : { at: "set", card: 0 });
        };
        const stop = wait(LONGEST_FONT_WAIT, begin);
        void fontsLoaded(cover.current).then(begin);
        return () => {
          gone = true;
          stop();
        };
      }
      case "set": {
        const frame = requestAnimationFrame(() => setStep({ at: "showing", card: step.card }));
        return () => cancelAnimationFrame(frame);
      }
      case "showing": {
        const { rest, hold } = INTRO_CARDS[step.card];
        return wait((rest ? LAG + BLOOM : FADE) + hold, () => setStep({ at: "dissolving", card: step.card }));
      }
      case "dissolving":
        return wait(FADE + GAP, () => setStep(after(step.card)));
      case "lifting": {
        remember("intro-seen", true);
        const [stopSeen, stopGone] = [wait(Math.max(SEEN, tapped.current + STILL_TAPPING - performance.now()), onSeen), wait(LIFT, onGone)];
        return () => {
          stopSeen();
          stopGone();
        };
      }
    }
  }, [step, onSeen, onGone]);

  function advance() {
    tapped.current = performance.now();
    if (step.at === "showing") setStep({ at: "dissolving", card: step.card });
    else if (step.at === "dissolving") setStep(after(step.card));
  }

  const card = "card" in step ? INTRO_CARDS[step.card] : null;
  return (
    <div
      ref={cover}
      className={`${styles.intro} ${step.at === "lifting" ? styles.lifting : ""}`}
      onPointerDown={advance}
    >
      <div className={`${styles.introText} ${step.at === "showing" ? styles.show : ""}`}>
        {card && <span className={styles.part}>{card.head}</span>}
        {card?.rest && <> <span className={`${styles.part} ${styles.rest}`}>{card.rest}</span></>}
      </div>
    </div>
  );
}
