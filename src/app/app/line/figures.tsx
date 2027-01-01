import type { ReactNode } from "react";
import styles from "./menu.module.css";

// Small moving pictures of the line, one for each thing a hand can do. A ring is the finger. Each also says it when
// it stands still, with an arrow or a second ring, for someone who asked for reduced motion.

const MIDDLE = 48;
const LINE = 24;
const TICKS = Array.from({ length: 21 }, (_, i) => MIDDLE + (i - 10) * 12);
const tick = (x: number) => `M${x} ${LINE - ((x - MIDDLE) % 60 ? 5 : 11)}V${LINE + ((x - MIDDLE) % 60 ? 5 : 11)}`;

/** The line up to its dot, which is the present. What is ahead is only faint marks. */
const Line = ({ dot }: { dot: number }) => (
  <>
    <path className={styles.line} d={`M-90 ${LINE}H${dot}`} />
    <path className={styles.ticks} d={TICKS.filter((x) => x < dot).map(tick).join("")} />
    <path className={styles.ahead} d={TICKS.filter((x) => x > dot).map(tick).join("")} />
  </>
);
const Dot = ({ x }: { x: number }) => <circle className={styles.dot} cx={x} cy={LINE} r={3.6} />;
const Light = ({ x, className = "" }: { x: number; className?: string }) => <circle className={`${styles.light} ${className}`} cx={x} cy={LINE} r={11} />;
const Finger = ({ x, y = LINE, className }: { x: number; y?: number; className: string }) => <circle className={`${styles.finger} ${className}`} cx={x} cy={y} r={8} />;

const Figure = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 96 48" aria-hidden="true">{children}</svg>;

export const HOW: readonly { does: string; so: string; figure: ReactNode }[] = [
  {
    does: "Tap the line",
    so: "to add something there",
    figure: <Figure><Line dot={78} /><Dot x={78} /><Light x={36} className={styles.stays} /><Finger x={36} className={styles.taps} /></Figure>,
  },
  {
    does: "Tap the dot",
    so: "to add this moment",
    figure: <Figure><Line dot={MIDDLE} /><Light x={MIDDLE} className={styles.stays} /><Dot x={MIDDLE} /><Finger x={MIDDLE} className={styles.taps} /></Figure>,
  },
  {
    does: "Drag sideways",
    so: "to travel",
    figure: (
      <Figure>
        <g className={styles.travels}><Line dot={72} /><Dot x={72} /><Finger x={40} className={styles.rests} /></g>
        <path className={styles.arrow} d="M26 43H54M29 40l-3 3 3 3M51 40l3 3-3 3" />
      </Figure>
    ),
  },
  {
    does: "Slide up or down",
    so: "to zoom",
    figure: (
      <Figure>
        <g className={styles.zooms}><Line dot={MIDDLE} /></g><Dot x={MIDDLE} />
        <Finger x={68} className={`${styles.rests} ${styles.slides}`} />
        <path className={styles.arrow} d="M82 10V38M79 13l3-3 3 3M79 35l3 3 3-3" />
      </Figure>
    ),
  },
  {
    does: "Double-tap",
    so: "to come back to now",
    figure: (
      <Figure>
        <g className={styles.returns}><Line dot={MIDDLE} /><Dot x={MIDDLE} /></g>
        <Finger x={28} y={30} className={styles.taps} /><Finger x={28} y={30} className={`${styles.taps} ${styles.again}`} />
      </Figure>
    ),
  },
  {
    does: "Hold, then slide",
    so: "to pick when",
    figure: (
      <Figure>
        <Line dot={78} /><Dot x={78} />
        <g className={styles.picks}><Light x={36} /><Finger x={36} className={styles.rests} /></g>
        <path className={styles.arrow} d="M24 43H60M27 40l-3 3 3 3M57 40l3 3-3 3" />
      </Figure>
    ),
  },
  {
    does: "Tap a photo or a name",
    so: "to open it",
    figure: (
      <Figure>
        <g transform="translate(0 -13)"><Line dot={78} /><Dot x={78} /><path className={styles.line} d={`M41 ${LINE}V40`} /><circle className={styles.dot} cx={41} cy={LINE} r={2} /></g>
        <g transform="translate(0 -1.5)"><g className={styles.opens}>
          <rect className={styles.photo} x={30} y={27} width={22} height={17} rx={1.5} />
          <path className={styles.photoLines} d="M31 41l6-6 5 4 4-4 5 5" /><circle className={styles.photoLines} cx={45} cy={31.5} r={1.5} /></g>
        </g>
        <Finger x={41} y={34} className={styles.taps} />
      </Figure>
    ),
  },
];
