import { useEffect, useRef, type ComponentProps } from "react";

/** The second tap of a double-tap comes sooner than this, however slow the hand. */
const QUICK_MS = 600;
/** As on the line. For what loses nothing: someone who means both taps, however quick, is slower than this. */
export const DOUBLE_TAP_MS = 300;
/** Two taps this close together were meant for one place. */
const SAME_PLACE_PX = 48;

interface Tap {
  at: number;
  x: number;
  y: number;
}
let last: Tap | null = null;
let before: Tap | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("click", ({ timeStamp, clientX, clientY }) => {
    before = last;
    last = { at: timeStamp, x: clientX, y: clientY };
  }, true);
}

/** Whether this click is the second tap of a double-tap, on whatever stood there a moment ago. */
export const isRepeat = ({ timeStamp, clientX, clientY }: MouseEvent, within = QUICK_MS) =>
  before !== null && timeStamp - before.at < within && Math.hypot(clientX - before.x, clientY - before.y) < SAME_PLACE_PX;

/**
 * A button for what cannot be taken back. It answers only a tap of its own: never the second tap of a
 * double-tap, nor one from before it had been on the screen long enough to be read.
 */
export function Deliberate({ onClick, ...button }: ComponentProps<"button">) {
  const since = useRef(Infinity);
  useEffect(() => {
    // Counted from when it is drawn. A tap that waited out a slow moment comes before that.
    const frame = requestAnimationFrame(() => (since.current = performance.now()));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <button
      type="button"
      {...button}
      onClick={(event) => {
        if (!isRepeat(event.nativeEvent) && event.timeStamp - since.current >= QUICK_MS) onClick?.(event);
      }}
    />
  );
}
