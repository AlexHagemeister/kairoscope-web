import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Entry } from "@/core/entry";
import { formatTiming } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";
import { toMinute } from "@/core/photo";
import { Near, Picked, Small } from "../add/photos";
import type { Mine } from "../person";
import { describeEntry } from "./describe";
import type { OwnPicture } from "./own-pictures";
import styles from "./spread.module.css";
import type { Lying } from "./things";

const OUT_MS = 460;
const BACK_MS = 320;
/** One after the other, so that it is a stack that opens and not a page that comes. */
const STAGGER_MS = 14;
const MOST_STAGGERED = 12;
/** Scrolled by more than this, it is no longer as it opened. */
const STIRS_PX = 4;
/** The soft edge at the foot of the page. */
const CLEAR_PX = 20;
/** Between two tiles, a finger means the nearest. */
const NEAR_MISS_PX = 10;
/** Names said above the photos. Those of the rest are a number. */
const NAMED = 2;

/**
 * The photos of a stack, spread out from where it lies, in time order. When its top picture is far down, it opens there,
 * and there is only room for the earlier ones above until it is scrolled, so that the line stays clear.
 */
export function Spread({ pictures, entries, from, isOpen, mine, held, onPick }: {
  pictures: readonly OwnPicture[];
  entries: ReadonlyMap<string, Entry>;
  from: Lying;
  isOpen: boolean;
  mine: Mine;
  /** What the line has of a photo already. */
  held(id: string): HTMLCanvasElement | undefined;
  onPick(picture: OwnPicture): void;
}) {
  const whole = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLUListElement>(null);
  /** Those above the row it opened at, and the room they take. */
  const [earlier, setEarlier] = useState<{ ids: ReadonlySet<string>; px: number }>({ ids: new Set(), px: 0 });
  /** It is as it opened: the earlier ones are not there yet. */
  const [isBelow, setBelow] = useState(false);
  /** Where it opens. Changes meanwhile move nothing. */
  const [opensAt] = useState(() => pictures.findIndex(({ id }) => id === from.sheets[0]));

  function uncover(page: HTMLElement) {
    delete page.dataset.asOpened;
    setBelow(false);
  }
  function goUp() {
    const page = whole.current!.closest<HTMLElement>("[data-page]")!;
    uncover(page);
    // By one row: several more come into sight over the line, and the one it opened at stays.
    page.scrollBy({ top: -grid.current!.children[0].clientHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  const touched = useRef<PointerEvent | null>(null);
  useEffect(() => {
    const onDown = (event: PointerEvent) => void (touched.current = event);
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  useLayoutEffect(() => {
    const page = whole.current!.closest<HTMLElement>("[data-page]")!;
    page.scrollTo(0, 0);
    const tiles = [...grid.current!.children];
    const tile = tiles[opensAt];
    if (!tile || tile.getBoundingClientRect().bottom <= page.getBoundingClientRect().bottom - CLEAR_PX) return;
    const down = (one: Element) => one.getBoundingClientRect().top - tiles[0].getBoundingClientRect().top;
    const start = Math.min(down(tile), page.scrollHeight - page.clientHeight);
    const count = tiles.findIndex((one) => down(one) >= start - 1);
    setEarlier({ ids: new Set(tiles.slice(0, count).map((one) => (one as HTMLElement).dataset.photo!)), px: down(tiles[count]) });
    setBelow(true);
    page.dataset.asOpened = "";
    page.scrollTo(0, start);
    // A browser scrolls by itself too, when what is on the page changes.
    const gone = new AbortController();
    let isTheirs = false;
    for (const by of ["touchmove", "wheel", "keydown"]) page.addEventListener(by, () => void (isTheirs = true), { passive: true, signal: gone.signal });
    // Ahead of what the page itself does as it scrolls (opened.tsx).
    page.addEventListener("scroll", () => {
      if (isTheirs && Math.abs(page.scrollTop - start) > STIRS_PX) uncover(page);
    }, { capture: true, signal: gone.signal });
    return () => {
      gone.abort();
      delete page.dataset.asOpened;
    };
  }, [opensAt]);

  useLayoutEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const screen = document.documentElement.clientHeight;
    const moving = [...(grid.current?.children ?? [])].flatMap((tile, i) => {
      const { left, top, width, height } = tile.getBoundingClientRect();
      const sheet = from.sheets.indexOf((tile as HTMLElement).dataset.photo!);
      // What lay in the stack is seen leaving it, also when its place is further down.
      if ((top > screen || top + height < 0) && !(isOpen && sheet >= 0)) return [];
      const [x, y] = [from.x - (left + width / 2), from.y - (top + height / 2)];
      const lying = { transform: `translate(${x}px, ${y}px) scale(${from.size / height}) rotate(${[0, -6, 5][Math.max(0, sheet)]}deg)`, opacity: sheet >= 0 ? 1 : 0 };
      const there = { transform: "none", opacity: 1 };
      // An empty frame does not fly. It waits in its place.
      const isEmpty = !tile.querySelector("canvas, img");
      return tile.animate(isOpen ? [isEmpty ? { ...there, opacity: 0 } : lying, there] : [there, { ...lying, opacity: 0 }], {
        duration: isOpen ? OUT_MS : BACK_MS,
        delay: isOpen && sheet < 0 ? Math.min(Math.abs(i - opensAt), MOST_STAGGERED) * STAGGER_MS : 0,
        easing: isOpen ? "cubic-bezier(0.2, 0.7, 0.2, 1)" : "ease-in",
        fill: isOpen ? "backwards" : "both",
      });
    });
    return () => moving.forEach((one) => one.cancel());
  }, [isOpen, from, opensAt]);

  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
  const counts = new Map<string, number>();
  for (const { entryId } of pictures) counts.set(entryId, (counts.get(entryId) ?? 0) + 1);
  // What most of them belong to comes first.
  const theirs = [...counts].sort((a, b) => b[1] - a[1]).flatMap(([id]) => entries.get(id) ?? []).map(describeEntry);
  const [first] = theirs;
  const others = theirs.length - NAMED;
  const above = pictures.filter(({ id }) => earlier.ids.has(id)).length;
  return (
    <div ref={whole} className={styles.spread} style={{ marginTop: isBelow ? earlier.px : 0 }}>
      <p className={styles.names}>
        {/* A name can hold a comma. */}
        {[...theirs.slice(0, NAMED).map(({ name }) => name), ...(others > 0 ? [`and ${others} more`] : [])].join(" · ")}
        {theirs.length === 1 && <span>{first.when}</span>}
        {/* Its room stays when it goes, or the photos would jump. */}
        {above > 0 && (
          <button type="button" style={{ visibility: isBelow ? "visible" : "hidden" }} onClick={(event) => { event.stopPropagation(); goUp(); }}>
            {above} earlier, above
          </button>
        )}
      </p>
      <ul
        ref={grid} className={styles.grid} style={{ "--across": Math.min(4, pictures.length) } as React.CSSProperties}
        onClick={(event) => {
          // Safari gives a tile a touch that was well beside it, and says it was on it. A key or VoiceOver has no finger.
          const finger = touched.current && event.timeStamp - touched.current.timeStamp < 1000 ? touched.current : null;
          const near = finger ? nearest(event.currentTarget, finger.clientX, finger.clientY) : (event.target as Element).closest("li");
          const picture = pictures.find(({ id }) => id === (near as HTMLElement | null | undefined)?.dataset.photo);
          if (!picture) return;
          event.stopPropagation();
          onPick(picture);
        }}
      >
        {pictures.map((picture, i) => {
          const { id, entryId, taken, photo, sending } = picture;
          if (isBelow && earlier.ids.has(id)) return null;
          const when = taken ? `taken ${formatTiming({ start: toMinute(taken), end: null }, locale, intlZones)}` : null;
          const words = [`photo ${i + 1} of ${pictures.length}`, entries.get(entryId)?.name, when].filter(Boolean).join(", ");
          return (
            <li key={id} data-photo={id} className={id === from.sheets[0] ? styles.top : undefined}>
              <button type="button" aria-label={words} className={sending ? styles.sending : undefined}>
                <Held id={id} held={held} />
                <Near scroller="[data-page]">{photo ? <Small photo={photo} album={mine.album} alt="" /> : <Picked file={sending!.file} photos={mine.photos} alt="" />}</Near>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The tile a finger meant, if any. */
function nearest(grid: Element, x: number, y: number): Element | undefined {
  const misses = [...grid.children].map((tile) => {
    const { left, right, top, bottom } = tile.getBoundingClientRect();
    return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  });
  const least = Math.min(...misses);
  return least <= NEAR_MISS_PX ? grid.children[misses.indexOf(least)] : undefined;
}

/** What the line drew of it, until its small copy is here. A copy, because the line lets go of its own. */
function Held({ id, held }: { id: string; held(id: string): HTMLCanvasElement | undefined }) {
  const [image] = useState(() => held(id));
  const draw = useCallback((canvas: HTMLCanvasElement | null) => {
    if (!canvas || !image?.width) return;
    [canvas.width, canvas.height] = [image.width, image.height];
    canvas.getContext("2d")!.drawImage(image, 0, 0);
  }, [image]);
  return image ? <canvas ref={draw} aria-hidden="true" /> : null;
}
