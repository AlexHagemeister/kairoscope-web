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
  /** There is more to choose from than shows. */
  const [goesOn, setGoesOn] = useState(false);
  /** What they had in view, to come back to when the phone is turned. */
  const inView = useRef<InView | null>(null);
  const which = spreadShown ? `spread ${spreadShown.key}` : shown.map(({ id }) => id).join();

  const isSpread = spreadShown !== null;

  useLayoutEffect(() => {
    const element = page.current;
    if (!element) return;
    inView.current = look(element);
    const fit = () => {
      setScrolls(element.scrollHeight > element.clientHeight + 1);
      const last = element.querySelector(":scope > ul > li:last-child")?.getBoundingClientRect().bottom ?? 0;
      setGoesOn(last - element.getBoundingClientRect().top + element.scrollTop > element.clientHeight);
      const before = inView.current;
      if (before && element.clientWidth !== before.width) {
        // The phone was turned. A photo that was in sight may be below the fold now, and the words are broken into other lines.
        if (before.photo) before.photo.scrollIntoView({ block: "nearest", inline: "center" });
        else if (before.words) element.scrollTop = scrolledTo(before.words, wordsIn(element)!);
      }
      inView.current = look(element);
    };
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(element);
    // Its own scrolling and that of the row of photos in it. A turn can scroll them too, before it is put right.
    const onScroll = () => {
      if (element.clientWidth === inView.current?.width) inView.current = look(element);
    };
    element.addEventListener("scroll", onScroll, true);
    return () => {
      sizes.disconnect();
      element.removeEventListener("scroll", onScroll, true);
    };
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
          className={`${styles.page} ${scrolls ? styles.scrolls : ""} ${goesOn ? styles.goesOn : ""}`}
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

interface InView {
  /** The page's, which changes when the phone is turned. */
  readonly width: number;
  /** The one nearest the middle, when it can be seen. */
  readonly photo: Element | undefined;
  readonly words: { readonly scrolled: number; readonly top: number; readonly height: number } | null;
}

function look(page: HTMLElement): InView {
  const { top, bottom, left, width } = page.getBoundingClientRect();
  const fromMiddle = (photo: Element) => {
    const box = photo.getBoundingClientRect();
    return Math.abs((box.left + box.right) / 2 - left - width / 2);
  };
  const [photo] = [...page.querySelectorAll("article li")].sort((a, b) => fromMiddle(a) - fromMiddle(b));
  const box = photo?.getBoundingClientRect();
  const isSeen = box && (box.top + box.bottom) / 2 > top && (box.top + box.bottom) / 2 < bottom;
  return { width: page.clientWidth, photo: isSeen ? photo : undefined, words: wordsIn(page) };
}

/** Where the words begin, from the top of all there is to scroll, and how tall they are. */
function wordsIn(page: HTMLElement): InView["words"] {
  const box = page.querySelector(`.${styles.words}`)?.getBoundingClientRect();
  return box ? { scrolled: page.scrollTop, top: box.top - page.getBoundingClientRect().top + page.scrollTop, height: box.height } : null;
}

/** As far into the words as before, or as far on the way to them. */
const scrolledTo = (before: NonNullable<InView["words"]>, { top, height }: NonNullable<InView["words"]>) =>
  before.scrolled < before.top ? (before.scrolled * top) / before.top : top + ((before.scrolled - before.top) * height) / before.height;
