import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { isBare } from "@/core/entry";
import type { Description } from "./describe";
import styles from "./opened.module.css";

/** Words longer than this read better from a straight left edge. */
export const SHORT = 160;
/** Scrolled by this share of their room, words have the place to themselves. */
const COVERS = 0.2;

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
  /** How much of the line the words have scrolled over, from 0 to 1. */
  onCover(share: number): void;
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
    let width = element.clientWidth;
    const fit = () => {
      setScrolls(element.scrollHeight > element.clientHeight + 1);
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      // The phone was turned, and what came into sight when it opened may be below the fold now.
      const middle = ({ left, right }: DOMRect) => Math.abs((left + right) / 2 - width / 2);
      const [photo] = [...element.querySelectorAll("article li")].sort((a, b) => middle(a.getBoundingClientRect()) - middle(b.getBoundingClientRect()));
      photo?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(element);
    return () => sizes.disconnect();
  }, [shown, spreadShown]);
  useLayoutEffect(() => {
    // Photos do it themselves, before they fly.
    if (isOpen && !isSpread) page.current?.scrollTo(0, 0);
  }, [which, isSpread, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      onCover(0);
    };
  }, [isOpen, which, onClose, onCover]);

  const [thing] = shown;
  const isPhoto = thing?.entry !== undefined && isBare(thing.entry);
  return (
    <section className={`${styles.opened} ${isOpen ? styles.open : ""}`} inert={!isOpen} aria-live="polite">
      <div className={styles.frame}>
        <div
          ref={page}
          data-page
          className={`${styles.page} ${scrolls ? styles.scrolls : ""}`}
          onScroll={({ currentTarget: { scrollTop, clientHeight } }) => {
            if (!isOpen) return;
            onCover(Math.min(1, scrollTop / (clientHeight * COVERS)));
          }}
        >
          {spreadShown && <div key={which} className={styles.text} onClick={onClose}>{spreadShown.photos(isOpen)}</div>}
          {shown.length === 1 && (
            <article
              key={`${thing.id} ${visit.count}`}
              className={`${styles.text} ${(thing.words?.length ?? 0) > SHORT ? styles.long : ""}`}
              onClick={onClose}
            >
              {/* A photo by itself is what there is to see, and only a voice needs a name for it. */}
              {isPhoto && more(thing)}
              {(thing.name || isPhoto) && <h2 className={isPhoto ? styles.unseen : undefined}>{thing.called}</h2>}
              <p className={styles.when}>{thing.when}</p>
              {thing.words && <p className={styles.words}>{thing.words}</p>}
              {thing.source && (
                <a href={thing.source.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
                  <span>{thing.source.title}</span>
                </a>
              )}
              {!isPhoto && more(thing)}
            </article>
          )}
          {shown.length > 1 && (
            <ul key={which} className={styles.text}>
              {shown.map(({ id, called, when }) => (
                <li key={id}>
                  <button type="button" onClick={() => onPick(id)}>
                    <b>{called}</b> <span>{when}</span>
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
