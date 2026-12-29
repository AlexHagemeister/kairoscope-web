import { useLayoutEffect, useRef } from "react";
import type { Entry } from "@/core/entry";
import { formatTiming } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";
import { toMinute } from "@/core/photo";
import { Near, Picked, Small } from "../add/photos";
import type { Mine } from "../person";
import { describeEntry } from "./describe";
import type { OwnPicture } from "./own-pictures";
import styles from "./spread.module.css";
import type { Spot } from "./things";

const OUT_MS = 460;
const BACK_MS = 320;
/** One after the other, so that it is a stack that opens and not a page that comes. */
const STAGGER_MS = 14;
const MOST_STAGGERED = 12;
/** Names said above the photos. Those of the rest are a number. */
const NAMED = 2;

/** The photos of a stack, spread out from where it lies, in time order. */
export function Spread({ pictures, entries, from, isOpen, mine, onPick }: {
  pictures: readonly OwnPicture[];
  entries: ReadonlyMap<string, Entry>;
  from: Spot;
  isOpen: boolean;
  mine: Mine;
  onPick(picture: OwnPicture): void;
}) {
  const grid = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const screen = document.documentElement.clientHeight;
    const moving = [...(grid.current?.children ?? [])].flatMap((tile, i) => {
      const { left, top, width, height } = tile.getBoundingClientRect();
      if (top > screen || top + height < 0) return [];
      const [x, y] = [from.x - (left + width / 2), from.y - (top + height / 2)];
      const lying = { transform: `translate(${x}px, ${y}px) scale(${from.size / height}) rotate(${[0, -6, 5][i % 3]}deg)`, opacity: i < 3 ? 1 : 0 };
      const there = { transform: "none", opacity: 1 };
      return tile.animate(isOpen ? [lying, there] : [there, { ...lying, opacity: 0 }], {
        duration: isOpen ? OUT_MS : BACK_MS,
        delay: isOpen ? Math.min(i, MOST_STAGGERED) * STAGGER_MS : 0,
        easing: isOpen ? "cubic-bezier(0.2, 0.7, 0.2, 1)" : "ease-in",
        fill: isOpen ? "backwards" : "both",
      });
    });
    return () => moving.forEach((one) => one.cancel());
  }, [isOpen, from]);

  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
  const theirs = [...new Set(pictures.map(({ entryId }) => entryId))].flatMap((id) => entries.get(id) ?? []).map(describeEntry);
  const [first] = theirs;
  const others = theirs.length - NAMED;
  return (
    <div className={styles.spread}>
      <p className={styles.names}>
        {/* A name can hold a comma. */}
        {[...theirs.slice(0, NAMED).map(({ name }) => name), ...(others > 0 ? [`and ${others} more`] : [])].join(" · ")}
        {theirs.length === 1 && <span>{first.when}</span>}
      </p>
      <ul ref={grid} className={styles.grid} style={{ "--across": Math.min(4, pictures.length) } as React.CSSProperties}>
        {pictures.map((picture, i) => {
          const { id, entryId, taken, photo, sending } = picture;
          const when = taken ? `taken ${formatTiming({ start: toMinute(taken), end: null }, locale, intlZones)}` : null;
          const words = [`photo ${i + 1} of ${pictures.length}`, entries.get(entryId)?.name, when].filter(Boolean).join(", ");
          return (
            <li key={id}>
              <button type="button" aria-label={words} className={sending ? styles.sending : undefined} onClick={(event) => {
                event.stopPropagation();
                onPick(picture);
              }}>
                <Near scroller="[data-page]">{photo ? <Small photo={photo} album={mine.album} alt="" /> : <Picked file={sending!.file} photos={mine.photos} alt="" />}</Near>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
