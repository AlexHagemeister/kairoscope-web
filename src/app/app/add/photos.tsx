import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { earlier, isLinked, smallSize, toMinute, type Photo } from "@/core/photo";
import { formatTiming, type GivenDate } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";
import { erasing, useErasing } from "../erasing";
import type { AlbumStore, Sending } from "../album";
import type { PhotosClient } from "../../photos-client";
import { Deliberate, DOUBLE_TAP_MS, isRepeat } from "./deliberate";
import { erasesWords, isNotLoaded } from "./photo-words";
import styles from "./photos.module.css";

const COPY = {
  elsewhere: "The photo itself is on your phone.",
  notLoaded: "That photo could not be loaded.",
  again: "try again",
  drop: "leave it out",
  moving: "On its way.",
  erase: "erase",
  erasing: "erasing",
  keep: "keep it",
};
const locale = () => new Intl.DateTimeFormat().resolvedOptions().locale;
const takenWords = (taken: GivenDate) => `taken ${formatTiming({ start: toMinute(taken), end: null }, locale(), intlZones)}`;
const photoWords = (photo: Photo, index: number, count: number) =>
  `photo ${index + 1} of ${count}${photo.taken ? `, ${takenWords(photo.taken)}` : ""}`;

/** An address on this page for something that has to be loaded or made first. `undefined` while it is on its way. */
function useAddress(make: () => Promise<string>, key: string): string | null | undefined {
  const [found, setFound] = useState<{ key: string; url: string | null }>();
  const latest = useRef(make);
  useEffect(() => {
    latest.current = make;
  });
  useEffect(() => {
    let here = true;
    latest.current().then((url) => here && setFound({ key, url }), () => here && setFound({ key, url: null }));
    return () => {
      here = false;
    };
  }, [key]);
  return found?.key === key ? found.url : undefined;
}

/** The small copy of a file the person picked. Without `photos` nobody is known to be signed in yet, and it waits. */
export function Picked({ file, photos, alt }: { file: Blob; photos: PhotosClient | undefined; alt: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made: string | undefined;
    let here = true;
    void photos?.look(file).then((answer) => {
      if (here && answer.ok) setUrl((made = URL.createObjectURL(answer.small)));
    });
    return () => {
      here = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [file, photos]);
  // A small copy made on this page: there is nothing for an image service to do.
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={alt} /> : <span className={styles.blank} />;
}

export function Small({ photo, album, alt, onLost }: {
  photo: Photo;
  album: AlbumStore;
  alt: string;
  /** Told whether the last try to load it failed. */
  onLost?(isLost: boolean): void;
}) {
  const [tries, setTries] = useState(0);
  useEffect(() => album.show(photo.id), [album, photo.id]);
  const url = useAddress(() => album.small(photo.id), `${photo.id} ${tries}`);
  useEffect(() => {
    if (url !== null || tries > 3) return;
    const timer = setTimeout(() => setTries(tries + 1), 4000 * 2 ** tries);
    return () => clearTimeout(timer);
  }, [url, tries]);
  useEffect(() => {
    // While another try is on its way, what the last one said stays.
    if (url !== undefined) onLost?.(url === null);
  }, [url, onLost]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={alt} onError={() => onLost?.(true)} /> : <span className={styles.blank} />;
}

/** How far past the edges of a row or a page its photos are loaded. */
const NEAR_PX = 400;

/** Shows a photo only while it can be seen in what scrolls it, or soon could be. */
export function Near({ scroller = "ul", children }: { scroller?: string; children: ReactNode }) {
  const place = useRef<HTMLSpanElement>(null);
  const [isNear, setNear] = useState(false);
  useEffect(() => {
    const row = place.current!.closest(scroller);
    const watcher = new IntersectionObserver((seen) => setNear(seen.at(-1)!.isIntersecting), { root: row, rootMargin: `${NEAR_PX}px` });
    watcher.observe(place.current!);
    return () => watcher.disconnect();
  }, [scroller]);
  return <span ref={place} className={styles.near}>{isNear ? children : <span className={styles.blank} />}</span>;
}

/** An entry's photos in a row: what is there, and what is on its way. */
export function Strip({ photos, sending, progress, album, client, chosen, large = false, onOpen }: {
  photos: readonly Photo[];
  sending: readonly Sending[];
  progress: ReadonlyMap<string, number>;
  album: AlbumStore;
  client: PhotosClient;
  /** The one they came here by, on the line. It is in view, and lit for a moment. */
  chosen?: string;
  /** They are all there is. */
  large?: boolean;
  onOpen(id: string): void;
}) {
  const [asked, setAsked] = useState<string | null>(null);
  const strip = useRef<HTMLUListElement>(null);
  /** More of them stand past either edge. */
  const [past, setPast] = useState({ left: false, right: false });
  const count = photos.length + sending.length;
  function look() {
    const row = strip.current;
    if (!row) return;
    const [left, right] = [row.scrollLeft > 4, row.scrollLeft + row.clientWidth < row.scrollWidth - 4];
    setPast((past) => (past.left === left && past.right === right ? past : { left, right }));
  }
  useLayoutEffect(() => {
    look();
    if (!strip.current) return;
    const sizes = new ResizeObserver(look);
    sizes.observe(strip.current);
    return () => sizes.disconnect();
  }, [count]);
  /** The one the words below are about: what they tapped, or the first that needs them. */
  const about = sending.find(({ key }) => key === asked) ?? sending.find(({ problem }) => problem);
  const trouble = useRef<HTMLParagraphElement>(null);
  const isAbout = about !== undefined;
  useEffect(() => {
    // Once what is around it has its size, and its page is at the top.
    const one = chosen && strip.current?.querySelector(`[data-photo="${chosen}"]`);
    if (one) one.scrollIntoView({ block: "nearest", inline: "center" });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // Under long words, or on a small phone, what can be done about it is out of sight.
    if (isAbout) trouble.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [isAbout]);
  if (count === 0) return null;
  return (
    <div className={styles.photos} onClick={(event) => event.stopPropagation()}>
      <ul ref={strip} className={`${styles.strip} ${large ? styles.large : ""} ${past.left ? styles.pastLeft : ""} ${past.right ? styles.pastRight : ""}`} onScroll={look}>
        {photos.map((photo, i) => {
          const words = photoWords(photo, i, photos.length);
          const wide = Math.min(1.6, Math.max(0.6, photo.width / photo.height));
          return (
            <li key={photo.id} data-photo={photo.id} className={photo.id === chosen ? styles.chosen : undefined} style={{ aspectRatio: wide }}>
              <button type="button" aria-label={`open ${words}`} onClick={() => onOpen(photo.id)}>
                <Near><Small photo={photo} album={album} alt="" /></Near>
              </button>
            </li>
          );
        })}
        {sending.map(({ key, file, problem }) => (
          <li key={key} data-photo={key} className={styles.sending}>
            <button
              type="button"
              aria-label={problem ? `a photo that was not added: ${problem}` : `adding a photo, ${Math.round((progress.get(key) ?? 0) * 100)} percent`}
              aria-pressed={about?.key === key}
              onClick={() => setAsked(asked === key ? null : key)}
            >
              <Near><Picked file={file} photos={client} alt="" /></Near>
              {problem ? <span className={styles.stuck}>!</span> : <span className={styles.bar}><i style={{ transform: `scaleX(${progress.get(key) ?? 0})` }} /></span>}
            </button>
          </li>
        ))}
      </ul>
      {/* Three that fill the row look like all there are. Large ones never do, and when they were stands in its place. */}
      {!large && (past.left || past.right) && <p className={styles.count}>{count} photos</p>}
      {about && (
        <p ref={trouble} className={styles.trouble} role="status">
          {about.problem ?? COPY.moving}{" "}
          {about.problem && <><button type="button" onClick={() => album.retry(about.key)}>{COPY.again}</button>{" "}</>}
          <Deliberate key={about.key} onClick={() => album.drop(about.key)}>{COPY.drop}</Deliberate>
        </p>
      )}
    </div>
  );
}

/** Photos over the whole screen, one at a time. Swipe goes from one to the next. */
export function Viewer({ photos, start, album, client, onClose }: {
  photos: readonly Photo[];
  start: string;
  album: AlbumStore;
  client: PhotosClient;
  onClose(): void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(start);
  /** Where that one stood, for when it goes. */
  const [stood, setStood] = useState(0);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const found = photos.findIndex(({ id }) => id === shown);
  const index = found >= 0 ? found : Math.min(stood, photos.length - 1);
  const photo = photos[index];
  const isErasing = useErasing();
  const erase = isErasing(photo?.id);
  /** Its photos go with an entry. */
  const isGoing = erase.busy || isErasing(photo?.entryId).busy;
  // The one that was shown is gone, and the one now in its place is what the buttons are about.
  if (found < 0 && photo) {
    setShown(photo.id);
    setAsking(false);
  }
  if (found >= 0 && found !== stood) setStood(found);

  useEffect(() => {
    const from = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => {
      if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (photos.length === 0) onClose();
  }, [photos.length, onClose]);
  const order = photos.map(({ id }) => id).join();
  useEffect(() => {
    const at = photos.findIndex(({ id }) => id === shown);
    if (row.current && at >= 0) row.current.scrollLeft = at * row.current.clientWidth;
    // Only when they open it, or the order changes. Swiping scrolls by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);
  if (!photo) return null;

  function turn(to: number) {
    const next = photos[to];
    if (!next || !row.current) return;
    row.current.scrollTo({ left: to * row.current.clientWidth, behavior: "smooth" });
  }
  async function run(action: Promise<{ ok: true } | { ok: false; message: string }>) {
    setBusy(true);
    erasing.clear(shown);
    const answer = await action;
    setBusy(false);
    setProblem(answer.ok ? null : answer.message);
  }
  function passBy() {
    setAsking(false);
    setProblem(null);
    erasing.clear(shown);
  }
  function close() {
    erasing.clear(shown);
    onClose();
  }
  async function moveEarlier() {
    const moved: Photo[] = [];
    let answer: Awaited<ReturnType<PhotosClient["move"]>> | undefined;
    for (const [one, place] of earlier(photos, index)) {
      answer = await client.move(one, place);
      if (answer.ok || answer.photo) moved.push(answer.photo!);
      if (!answer.ok) break;
    }
    // Together, so that the row is not seen halfway.
    for (const one of moved) album.takeIn(one);
    return answer ?? { ok: true as const };
  }

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={photoWords(photo, index, photos.length)}
      tabIndex={-1}
      className={styles.viewer}
      onKeyDown={(event) => {
        // Whatever is open under this one stays open.
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
        if (event.key === "ArrowLeft") turn(index - 1);
        if (event.key === "ArrowRight") turn(index + 1);
      }}
    >
      <div
        ref={row}
        className={styles.row}
        onScroll={({ currentTarget: { scrollLeft, clientWidth } }) => {
          const at = photos[Math.round(scrollLeft / clientWidth)];
          if (at && at.id !== shown) {
            passBy();
            setShown(at.id);
          }
        }}
      >
        {photos.map((one, i) => (
          <figure key={one.id} aria-hidden={i !== index}>
            {Math.abs(i - index) <= 1 && <Full photo={one} album={album} isShown={i === index} alt={photoWords(one, i, photos.length)} />}
          </figure>
        ))}
      </div>
      <div className={styles.top}>
        <button type="button" onClick={close}><span>close</span></button>
        {photos.length > 1 && <p aria-hidden="true">{index + 1} of {photos.length}</p>}
      </div>
      <div className={styles.bottom}>
        <p role="status">{erase.problem ?? problem ?? (asking || isGoing ? erasesWords([photo], true) : photo.taken ? takenWords(photo.taken) : "")}</p>
        {isLinked(photo) && !asking && !isGoing && <p>{COPY.elsewhere}</p>}
        {asking || isGoing ? (
          // "Keep it" is as wide as the row it stands in for, so that it is what "delete photo" turns into.
          // It goes once the photo is being erased, which cannot be stopped.
          <div className={styles.sure}>
            <Deliberate aria-disabled={busy || isGoing} onClick={() => {
              if (busy || isGoing) return;
              setAsking(false);
              void erasing.run(photo.id, () => album.remove(photo.id));
            }}>
              <span>{isGoing ? COPY.erasing : COPY.erase}</span>
            </Deliberate>
            {!isGoing && <button type="button" onClick={() => setAsking(false)}><span>{COPY.keep}</span></button>}
          </div>
        ) : (
          <div>
            {index > 0 && <button type="button" aria-disabled={busy} onClick={({ nativeEvent }) => !busy && !isRepeat(nativeEvent, DOUBLE_TAP_MS) && void run(moveEarlier())}><span>move left</span></button>}
            <button type="button" onClick={() => { setProblem(null); erasing.clear(photo.id); setAsking(true); }}><span>delete photo</span></button>
          </div>
        )}
      </div>
    </div>
  );
}

/** A photo passed by on the way to another is not worth sending. */
const LINGER_MS = 350;

/**
 * The small copy at once, and the full-size photo over it once it has come. Of a photo that stays in the
 * person's own library there is only the small copy, which is never drawn larger than it is.
 */
function Full({ photo, album, isShown, alt }: { photo: Photo; album: AlbumStore; isShown: boolean; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "here" | "failed">("loading");
  const [isSmallLost, setSmallLost] = useState(false);
  const linked = isLinked(photo);
  useEffect(() => {
    if (!isShown || url || linked) return;
    const left = new AbortController();
    const timer = setTimeout(async () => {
      const found = await album.full(photo.id, left.signal);
      if (left.signal.aborted) return;
      setUrl(found);
      if (!found) setState("failed");
    }, LINGER_MS);
    return () => {
      left.abort();
      clearTimeout(timer);
    };
  }, [isShown, url, photo.id, linked, album]);
  const most = linked ? smallSize(photo) : undefined;
  return (
    <>
      <span className={styles.small} style={{ aspectRatio: photo.width / photo.height, maxWidth: most?.width, maxHeight: most?.height }}><Small photo={photo} album={album} alt={state === "here" ? "" : alt} onLost={setSmallLost} /></span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt={alt} className={state === "here" ? styles.here : ""} onLoad={() => setState("here")} onError={() => setState("failed")} />}
      {isNotLoaded(photo, isSmallLost, state === "failed") && isShown && <figcaption>{COPY.notLoaded}</figcaption>}
    </>
  );
}
