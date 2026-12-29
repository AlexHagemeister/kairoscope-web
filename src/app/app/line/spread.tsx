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
export const STIRS_PX = 4;
/** The soft edge at the foot of the page. */
const CLEAR_PX = 20;
/** Between two tiles, a finger means the nearest. */
const NEAR_MISS_PX = 10;
/** Loaded ahead, for when it is scrolled up: a screen of them. */
const ABOVE = 20;
/** Names said above the photos. Those of the rest are a number. */
const NAMED = 2;

/**
 * The photos of a stack, spread out from where it lies, in time order. When its top picture is far down, it opens there,
 * and the earlier ones are above, out of sight until it is scrolled, so that the line stays clear.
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
  /** Those above the first row in sight, and how far down that row is. */
  const [earlier, setEarlier] = useState({ count: 0, px: 0 });
  /** Where it opens. Changes meanwhile move nothing. */
  const [opensAt] = useState(() => pictures.findIndex(({ id }) => id === from.sheets[0]));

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
    const stop = () => {
      delete page.dataset.from;
      page.removeEventListener("scroll", settle);
    };
    function settle() {
      if (Math.abs(page.scrollTop - start) <= STIRS_PX) return;
      stop();
      setEarlier({ count: 0, px: 0 });
    }
    setEarlier({ count, px: down(tiles[count]) });
    page.dataset.from = String(start);
    page.scrollTo(0, start);
    page.addEventListener("scroll", settle);
    return stop;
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

  // Those just above are clipped away, so nothing sees that they are near.
  const { count: hidden } = earlier;
  const [above] = useState(() => pictures.slice(Math.max(0, opensAt - ABOVE), opensAt).flatMap(({ photo }) => photo?.id ?? []));
  useEffect(() => {
    if (hidden === 0) return;
    const timer = setTimeout(() => above.forEach((id) => void mine.album.small(id).catch(() => {})), OUT_MS);
    return () => clearTimeout(timer);
  }, [hidden, above, mine]);

  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
  const counts = new Map<string, number>();
  for (const { entryId } of pictures) counts.set(entryId, (counts.get(entryId) ?? 0) + 1);
  // What most of them belong to comes first.
  const theirs = [...counts].sort((a, b) => b[1] - a[1]).flatMap(([id]) => entries.get(id) ?? []).map(describeEntry);
  const [first] = theirs;
  const others = theirs.length - NAMED;
  return (
    <div
      ref={whole} className={`${styles.spread} ${earlier.count > 0 ? styles.below : ""}`}
      data-from={earlier.px} style={{ "--from": `${earlier.px}px` } as React.CSSProperties}
    >
      <p key={earlier.px} className={styles.names}>
        {/* A name can hold a comma. */}
        {[...theirs.slice(0, NAMED).map(({ name }) => name), ...(others > 0 ? [`and ${others} more`] : [])].join(" · ")}
        {theirs.length === 1 && <span>{first.when}</span>}
        {earlier.count > 0 && <span>{earlier.count} earlier, above</span>}
      </p>
      <ul
        ref={grid} className={styles.grid} style={{ "--across": Math.min(4, pictures.length) } as React.CSSProperties}
        onClick={(event) => {
          // Safari gives a tile a touch that was well beside it, and says it was on it. A key or VoiceOver has no finger.
          const finger = touched.current && event.timeStamp - touched.current.timeStamp < 1000 ? touched.current : null;
          const near = finger ? nearest(event.currentTarget, finger.clientX, finger.clientY) : tileOf(event);
          if (near < 0) return;
          event.stopPropagation();
          onPick(pictures[near]);
        }}
      >
        {pictures.map((picture, i) => {
          const { id, entryId, taken, photo, sending } = picture;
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

const tileOf = ({ target, currentTarget }: React.MouseEvent) => [...currentTarget.children].findIndex((tile) => tile.contains(target as Node));

/** The tile a finger meant, or -1. */
function nearest(grid: Element, x: number, y: number): number {
  const misses = [...grid.children].map((tile) => {
    const { left, right, top, bottom } = tile.getBoundingClientRect();
    return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  });
  const least = Math.min(...misses);
  return least <= NEAR_MISS_PX ? misses.indexOf(least) : -1;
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
