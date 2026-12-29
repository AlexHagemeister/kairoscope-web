import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Description } from "./describe";
import styles from "./opened.module.css";
import { STIRS_PX } from "./spread";

/** Words longer than this read better from a straight left edge. */
const SHORT = 160;
/** Scrolled by this share of their room, words have the place to themselves. Less, and they print over the ruler's. */
const COVERS = 0.2;
/** Scrolled this far, they reach the ruler's words. */
const REACHES_PX = 16;

/**
 * What a tap on the line opened, under the ruler, where the person's own things were: one thing to read, several to
 * choose from, or the photos of a stack. The line stays in reach above it. Only words too long for the space take the finger,
 * to scroll, and they scroll up over the line.
 */
export function Opened({ things, spread, more, foot, onPick, onClose, onCover }: {
  things: readonly Description[];
  /** The photos of a stack, instead of things. It is told when it goes back. */
  spread: { key: number; photos(isOpen: boolean): ReactNode } | null;
  /** What else belongs under one of them. */
  more(thing: Description): ReactNode;
  /** What stays in reach at the bottom, however much there is to read. */
  foot(thing: Description): ReactNode;
  onPick(id: string): void;
  onClose(): void;
  /** How much of the line the words have scrolled over, and how much of the ruler's words, from 0 to 1. */
  onCover(share: number, words: number): void;
}) {
  // What closes stays while it fades.
  const [{ things: shown, spread: spreadShown }, setShown] = useState({ things, spread });
  const isOpen = things.length > 0 || spread !== null;
  if (isOpen && (things !== shown || spread !== spreadShown)) setShown({ things, spread });
  /** Counts the openings. Each starts afresh: nothing is still being asked, and what needs them scrolls into sight. */
  const [visit, setVisit] = useState({ isOpen, count: 0 });
  if (visit.isOpen !== isOpen) setVisit({ isOpen, count: visit.count + Number(isOpen) });
  const page = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const which = spreadShown ? `spread ${spreadShown.key}` : shown.map(({ id }) => id).join();

  const isSpread = spreadShown !== null;

  useLayoutEffect(() => {
    const element = page.current;
    if (!element) return;
    const fit = () => setScrolls(element.scrollHeight > element.clientHeight + 1);
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(element);
    return () => sizes.disconnect();
  }, [shown, spreadShown]);
  useLayoutEffect(() => {
    // Photos find their own place.
    if (isOpen && !isSpread) page.current?.scrollTo(0, 0);
  }, [which, isSpread, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      onCover(0, 0);
    };
  }, [isOpen, which, onClose, onCover]);

  const [thing] = shown;
  return (
    <section className={`${styles.opened} ${isOpen ? styles.open : ""}`} inert={!isOpen} aria-live="polite">
      <div className={styles.frame}>
        <div
          ref={page}
          data-page
          className={`${styles.page} ${scrolls ? styles.scrolls : ""}`}
          onScroll={({ currentTarget: { scrollTop, clientHeight, dataset } }) => {
            if (!isOpen) return;
            // Where photos began, nothing is over the line yet (spread.tsx).
            const past = Math.abs(scrollTop - Number(dataset.from ?? NaN)) <= STIRS_PX ? 0 : scrollTop;
            onCover(Math.min(1, past / (clientHeight * COVERS)), Math.min(1, past / REACHES_PX));
          }}
        >
          {spreadShown && <div key={which} className={styles.text} onClick={onClose}>{spreadShown.photos(isOpen)}</div>}
          {shown.length === 1 && (
            <article
              key={`${thing.id} ${visit.count}`}
              className={`${styles.text} ${(thing.words?.length ?? 0) > SHORT ? styles.long : ""}`}
              onClick={onClose}
            >
              <h2>{thing.name}</h2>
              <p className={styles.when}>{thing.when}</p>
              {thing.words && <p className={styles.words}>{thing.words}</p>}
              {thing.source && (
                <a href={thing.source.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
                  <span>{thing.source.title}</span>
                </a>
              )}
              {more(thing)}
            </article>
          )}
          {shown.length > 1 && (
            <ul key={which} className={styles.text}>
              {shown.map(({ id, name, when }) => (
                <li key={id}>
                  <button type="button" onClick={() => onPick(id)}>
                    <b>{name}</b> <span>{when}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {shown.length === 1 && <div key={`${thing.id} ${visit.count}`} className={styles.foot}>{foot(thing)}</div>}
      </div>
    </section>
  );
}
