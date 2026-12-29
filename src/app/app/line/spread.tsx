import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { isBare, lineName, type Entry } from "@/core/entry";
import { SIDEWAYS_PX } from "@/core/layout";
import { formatTiming, fromUnixMs } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";
import { covering, toMinute } from "@/core/photo";
import { Near, Picked, Small } from "../add/photos";
import type { Mine } from "../person";
import { describeEntry } from "./describe";
import type { OwnPicture } from "./own-pictures";
import styles from "./spread.module.css";
import { ACROSS, ACROSS_SIDEWAYS, beginsAt, FIRST_SEEN, type Lying, type Spot } from "./things";

const SIDEWAYS = `(max-height: ${SIDEWAYS_PX}px)`;
const onTurn = (then: () => void) => {
  const media = matchMedia(SIDEWAYS);
  media.addEventListener("change", then);
  return () => media.removeEventListener("change", then);
};

const OUT_MS = 460;
const BACK_MS = 320;
/** One after the other, so that it is a stack that opens and not a page that comes. */
const STAGGER_MS = 14;
const MOST_STAGGERED = 12;
/** Between two tiles, a finger means the nearest. */
const NEAR_MISS_PX = 10;
/** So long after the earlier ones came, a tap is still about bringing them. */
const BROUGHT_MS = 400;
/** Names said above the photos. Those of the rest are a number. */
const NAMED = 2;

/**
 * The photos of a stack, spread out from where it lies, in time order from its top picture on. The first tile brings
 * the earlier ones, and only a tap on it adds anything.
 */
export function Spread({ pictures, entries, from, isOpen, mine, held, lies, onPick }: {
  pictures: readonly OwnPicture[];
  entries: ReadonlyMap<string, Entry>;
  from: Lying;
  isOpen: boolean;
  mine: Mine;
  /** What the line has of a photo already. */
  held(id: string): HTMLCanvasElement | undefined;
  /** Where the stack with this photo on top lies by now. */
  lies(id: string): Spot | null | undefined;
  onPick(picture: OwnPicture): void;
}) {
  const isSideways = useSyncExternalStore(onTurn, () => matchMedia(SIDEWAYS).matches);
  const inRow = isSideways ? ACROSS_SIDEWAYS : ACROSS;
  const whole = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLUListElement>(null);
  /** Those before its top picture. Changes meanwhile move nothing. */
  const [earlier] = useState<ReadonlySet<string>>(() =>
    new Set(pictures.slice(0, beginsAt(pictures.findIndex(({ id }) => id === from.sheets[0]), inRow)).map(({ id }) => id)));
  const [isWhole, setWhole] = useState(false);
  const [opened] = useState(() => Date.now());
  /** A tile, and where it stood when the earlier ones were asked for. */
  const stood = useRef<{ tile: Element; top: number; at: number } | null>(null);

  useLayoutEffect(() => whole.current!.closest("[data-page]")!.scrollTo(0, 0), []);
  useLayoutEffect(() => {
    if (!stood.current) return;
    const { tile, top } = stood.current;
    whole.current!.closest("[data-page]")!.scrollTop += tile.getBoundingClientRect().top - top;
  }, [isWhole]);
  function bringEarlier() {
    const tile = grid.current!.lastElementChild!;
    stood.current = { tile, top: tile.getBoundingClientRect().top, at: performance.now() };
    // Those that will be in sight, the nearest first, ahead of the ones further up.
    const near = pictures.filter(({ id }) => earlier.has(id)).slice(-FIRST_SEEN).reverse();
    for (const { photo } of near) if (photo) void mine.album.small(photo.id).catch(() => {});
    setWhole(true);
  }

  const touched = useRef<PointerEvent | null>(null);
  useEffect(() => {
    const onDown = (event: PointerEvent) => void (touched.current = event);
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  const goesTo = useRef(lies);
  useEffect(() => void (goesTo.current = lies));
  useLayoutEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const screen = document.documentElement.clientHeight;
    // After a turn the stack may not be on the screen any more. Then they fade where they are.
    const at = isOpen ? from : goesTo.current(from.sheets[0]);
    const moving = [...(grid.current?.children ?? [])].flatMap((tile, i) => {
      const { left, top, width, height } = tile.getBoundingClientRect();
      const sheet = from.sheets.indexOf((tile as HTMLElement).dataset.photo!);
      // What lay in the stack is seen leaving it, also when its place is further down.
      if ((top > screen || top + height < 0) && !(isOpen && sheet >= 0)) return [];
      const there = { transform: "none", opacity: 1 };
      const lying = at ? {
        transform: `translate(${at.x - (left + width / 2)}px, ${at.y - (top + height / 2)}px) scale(${at.size / height}) rotate(${[0, -5, 4][Math.max(0, sheet)]}deg)`,
        opacity: sheet >= 0 ? 1 : 0,
      } : there;
      // An empty frame does not fly. It waits in its place.
      const isEmpty = !tile.querySelector("canvas, img");
      return tile.animate(isOpen ? [isEmpty ? { ...there, opacity: 0 } : lying, there] : [there, { ...lying, opacity: 0 }], {
        duration: isOpen ? OUT_MS : BACK_MS,
        delay: isOpen && sheet < 0 ? Math.min(i, MOST_STAGGERED) * STAGGER_MS : 0,
        easing: isOpen ? "cubic-bezier(0.2, 0.7, 0.2, 1)" : "ease-in",
        fill: isOpen ? "backwards" : "both",
      });
    });
    return () => moving.forEach((one) => one.cancel());
  }, [isOpen, from]);

  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
  const counts = new Map<string, number>();
  for (const { entryId } of pictures) counts.set(entryId, (counts.get(entryId) ?? 0) + 1);
  // What most of them belong to comes first.
  const all = [...counts].sort((a, b) => b[1] - a[1]).flatMap(([id]) => entries.get(id) ?? []);
  const theirs = all.filter((entry) => !isBare(entry)).map((entry) => describeEntry(entry));
  const bare = all.filter(isBare);
  const alone = bare.reduce((sum, { id }) => sum + counts.get(id)!, 0);
  // When there is no name to say, when it was says what they are.
  const covered = theirs.length === 0 ? covering(bare.map(({ timing }) => timing), { zones: intlZones, now: fromUnixMs(opened) }) : null;
  const [first] = theirs;
  const others = theirs.length - NAMED;
  const above = pictures.filter(({ id }) => earlier.has(id)).length;
  const across = Math.min(inRow, pictures.length);
  return (
    <div ref={whole} className={styles.spread}>
      <p className={styles.names}>
        {/* A name can hold a comma. */}
        {covered ? formatTiming(covered, locale, intlZones)
          : [...theirs.slice(0, NAMED).map(({ called }) => called), ...(others > 0 ? [`and ${others} more`] : []), ...(alone > 0 ? [alone === 1 ? "a photo" : `${alone} photos`] : [])].join(" · ")}
        {theirs.length === 1 && alone === 0 && <span>{first.when}</span>}
      </p>
      <ul
        ref={grid} className={styles.grid} style={{ "--across": across } as React.CSSProperties}
        onClick={(event) => {
          // A double tap on the tile is not about the photo that takes its place.
          if (stood.current && performance.now() - stood.current.at < BROUGHT_MS) return event.stopPropagation();
          // Safari gives a tile a touch that was well beside it, and says it was on it. A key or VoiceOver has no finger.
          const finger = touched.current && event.timeStamp - touched.current.timeStamp < 1000 ? touched.current : null;
          const near = finger ? nearest(event.currentTarget, finger.clientX, finger.clientY) : (event.target as Element).closest("li");
          if (near && near === grid.current!.querySelector("[data-earlier]")) {
            event.stopPropagation();
            return bringEarlier();
          }
          const picture = pictures.find(({ id }) => id === (near as HTMLElement | null | undefined)?.dataset.photo);
          if (!picture) return;
          event.stopPropagation();
          onPick(picture);
        }}
      >
        {above > 0 && !isWhole && (
          <li data-earlier>
            <button type="button" className={styles.earlier} aria-label={`show ${above} earlier photos`}><b>{above}</b> earlier</button>
          </li>
        )}
        {pictures.map((picture, i) => {
          const { id, entryId, taken, photo, sending } = picture;
          if (!isWhole && earlier.has(id)) return null;
          // The last of the earlier ones takes the place of the tile that brought them, and the rest stay where they are.
          const column = i === 0 && above > 0 ? 1 + ((across - ((above - 1) % across)) % across) : undefined;
          const when = taken ? `taken ${formatTiming({ start: toMinute(taken), end: null }, locale, intlZones)}` : null;
          const words = [`photo ${i + 1} of ${pictures.length}`, nameOf(entries.get(entryId)), when].filter(Boolean).join(", ");
          return (
            <li key={id} data-photo={id} className={id === from.sheets[0] ? styles.top : undefined} style={{ gridColumnStart: column }}>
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

const nameOf = (entry: Entry | undefined) => entry && lineName(entry);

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
