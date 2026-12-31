"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { covering } from "@/core/photo";
import { formatGiven, fromUnixMs, type EntryTiming, type GivenDate } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";
import { Account, useAccount } from "../account";
import { Adding, type AddingHandle } from "../add/adding";
import { OwnActions, OwnPhotos } from "../add/own";
import { Viewer } from "../add/photos";
import { useAlbum, usePerson } from "../person";
import { player } from "../player";
import { describeEntry, describeHistory, HISTORY_ITEMS, type Description } from "./describe";
import { HINTS, knownHere, nextHint, rememberKnown, shownBy, type Hint } from "./hints";
import { startInstrument, type Instrument } from "./instrument";
import { Intro } from "./intro";
import styles from "./line.module.css";
import { recall, remember } from "./memory";
import { Menu } from "./menu";
import { Opened } from "./opened";
import { idInRow, loaderFor, useOwnEntries, useOwnItems, useOwnPictures, usePlaces } from "./own-pictures";
import openedStyles from "./opened.module.css";
import { useSeenScreen } from "./seen-screen";
import { Spread } from "./spread";
import { createThings, type Lying, type Things } from "./things";

const never = () => () => {};
/** Photos that are spread out take most of the screen, and a tap on one opens it. */
const CLOSES = { anywhere: "tap anywhere to close", here: "tap here to close" };
/** What the dot asks for while nothing of theirs is on the line. */
const FIRST = "Tap the dot to add this moment";
/** How long a hint takes to leave (line.module.css). The next one comes after it. */
const HINT_FADES_MS = 1200;
/** Between the words at the top or bottom of the screen and the things on the line. */
const CLEAR_PX = 14;
/** A finger finds the "+" this far outside its ring (add.module.css). */
const PLUS_REACH_PX = 8;
/** Semitones for a tick that goes by under a finger, from tens of years to minutes. The same as on the disc, and one step more. */
const PITCHES = [-4, -2, 0, 2, 4, 6];
/** A tick on the line is softer than one on the disc. */
const MARK_LOUD = 0.5;
/** Held sideways the return text is the lowest thing at the top. A finger finds it 4 px under its line, and names keep a little clear of that. */
const UNDER_RETURN_PX = 7;

/**
 * The line, full screen. Nothing of it comes from the server: the server and the phone write dates
 * differently, and only the phone knows whether it has seen the intro.
 */
export function Line() {
  const onPhone = useSyncExternalStore(never, () => true, () => false);
  return onPhone ? <Screen /> : null;
}

function Screen() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const captionText = useRef<HTMLSpanElement>(null);
  const ageText = useRef<HTMLParagraphElement>(null);
  const instrument = useRef<Instrument | null>(null);
  const [introGone, setIntroGone] = useState(false);
  /** Nothing that can be seen is dead: the controls answer as soon as the line shows through the black. */
  const [live, setLive] = useState(false);
  const [away, setAway] = useState(false);
  const [soundOn, setSoundOn] = useState(() => !recall("sound-off"));
  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOn, setHistoryOn] = useState(() => !recall("history-off"));
  /** What needs no hint any more. For adding: something that began with a finger on the line was put up. */
  const [known, setKnown] = useState(knownHere);
  const learn = useCallback((hint: Hint) => {
    rememberKnown(hint);
    setKnown((was) => (was[hint] ? was : { ...was, [hint]: true }));
  }, []);
  const [openIds, setIds] = useState<string[]>([]);
  /** The photo on the line that they came to an entry by. */
  const [cameBy, setCameBy] = useState<string | null>(null);
  /** The photos of a stack, spread out under the ruler. */
  const [spread, setSpread] = useState<{ key: number; ids: string[]; from: Lying } | null>(null);
  const setOpenIds = useCallback((ids: string[], picture: string | null = null) => {
    setIds((were) => (ids.length === 0 && were.length === 0 ? were : ids));
    setCameBy(picture);
    setSpread(null);
  }, []);
  const [composing, setComposing] = useState(false);
  /** Something is said that is not on the line yet. */
  const [noted, setNoted] = useState(false);
  /** What a finger resting on the line points at. */
  const [pointed, setPointed] = useState<GivenDate | null>(null);
  const [photo, setPhoto] = useState<{ entryId: string; id: string } | null>(null);
  const screen = useRef<HTMLDivElement>(null);
  const adding = useRef<AddingHandle>(null);
  /** What is being added began with a finger on the line, and not on the dot. */
  const beganThere = useRef(false);

  const hint = useRef<HTMLParagraphElement>(null);
  /** For the line, which tells later what was done. */
  const hintNow = useRef<Hint | null>(null);
  const returnText = useRef<HTMLButtonElement>(null);
  const floor = useRef<HTMLDivElement>(null);
  const things = useRef<Things | null>(null);
  const account = useAccount();
  const { userId, entries: saved, isRead, mine } = usePerson();
  const album = useAlbum(mine?.album);
  const entries = useOwnEntries(saved, album);
  const pictures = useOwnPictures(album);
  const own = useOwnItems(entries, pictures);
  const onLine = usePlaces(pictures);
  const coming = album.sending.some((one) => !("facts" in one));
  // A stack belongs to whoever was here, also when it is the same person who comes back.
  const [whose, setWhose] = useState(userId);
  if (whose !== userId) {
    setWhose(userId);
    setSpread(null);
  }
  /** For the loader, which asks later. */
  const latest = useRef(pictures);
  useEffect(() => {
    latest.current = pictures;
  }, [pictures]);
  // Straight from what is there now, so what is deleted or signed out of closes by itself.
  const open = useMemo((): Description[] => openIds.flatMap((id) => {
    const entry = entries.get(id);
    return (entry ? describeEntry(entry, album.photos.get(id)?.length) : describeHistory(id)) ?? [];
  }), [openIds, entries, album.photos]);

  const spreadPictures = useMemo(() => spread?.ids.flatMap((id) => pictures?.get(id) ?? []) ?? [], [spread, pictures]);
  const spreading = spreadPictures.length > 0;
  const spreadOut = useMemo(() => spread && mine && spreadPictures.length > 0 ? {
    key: spread.key,
    photos: (isOpen: boolean) => (
      <Spread
        pictures={spreadPictures} entries={entries} from={spread.from} isOpen={isOpen} mine={mine}
        held={(id) => things.current?.held(id)} lies={(id) => things.current?.lies(id)}
        onPick={({ id, entryId }) => {
          player.touch();
          setOpenIds([entryId], id);
        }}
      />
    ),
  } : null, [spread, spreadPictures, entries, mine, setOpenIds]);
  const chosen = cameBy === null ? undefined : pictures?.get(cameBy);

  useEffect(() => {
    if (!canvas.current || !returnText.current) return;
    // Asked once, since what is seen is told in every frame.
    let noted = recall("history-seen");
    let spreads = 0;
    const laid = createThings(canvas.current, HISTORY_ITEMS, {
      onOpen: setOpenIds,
      onClose: () => setOpenIds([]),
      onSpread: (ids, from) => {
        setOpenIds([]);
        setSpread({ key: ++spreads, ids, from });
      },
      goTo: (gaze) => instrument.current?.goTo(gaze),
      heading: () => instrument.current?.heading() ?? null,
      onPoint(date, lifted) {
        setPointed(lifted ? null : date);
        if (!date || !lifted) return;
        if (adding.current?.canBegin()) beganThere.current = true;
        adding.current?.at(date);
      },
      onMark: (fine) => player.click(PITCHES[fine], MARK_LOUD),
      canAdd: () => adding.current?.canBegin() ?? false,
      onAdd(date) {
        const began = adding.current?.tap(date) ?? false;
        beganThere.current = began && date !== null;
        return began;
      },
      onAddAlone: () => adding.current?.mayType(),
      onAddSettled: () => adding.current?.mayTouch(),
      isAddUntouched: () => adding.current?.isUntouched() ?? true,
      onAddTakenBack: () => adding.current?.takeBack(),
      onTouched: player.touch,
      // A tap while adding is not a finger resting on the line.
      onSay: (date) => adding.current?.at(date),
      onUnseen: (id) => setOpenIds([id]),
      onHistorySeen: () => {
        if (noted) return;
        noted = true;
        learn("see");
      },
      room() {
        const height = canvas.current!.clientHeight;
        // Held sideways the hint row is at the top, and takes no room from what is under the line.
        const row = hint.current!.getBoundingClientRect().top;
        const isAtTop = row < height / 2;
        const bottom = height - (isAtTop ? floor.current!.getBoundingClientRect().top : row - CLEAR_PX);
        // The name of the time in view shows only near the beginning, and there history is at its fullest. The return text is
        // measured where it stands when it shows, and not on its way there.
        const said = isAtTop ? returnText.current!.offsetTop + returnText.current!.offsetHeight + UNDER_RETURN_PX : ageText.current!.getBoundingClientRect().bottom + CLEAR_PX;
        // On a narrow screen signing in stands under the caption, and a finger must not find it by mistake.
        const account = screen.current!.querySelector("[data-account]")?.getBoundingClientRect().bottom ?? 0;
        // They move in with the safe area when the phone is held sideways.
        const plus = screen.current!.querySelector("[data-plus]")?.getBoundingClientRect();
        const corner = plus ? screen.current!.clientWidth - plus.left + PLUS_REACH_PX + CLEAR_PX : 0;
        const cornerRise = plus ? height - plus.top + PLUS_REACH_PX : 0;
        return { height, top: Math.max(said, account), bottom, corner, cornerRise };
      },
      note: () => screen.current!.querySelector("[data-tells]")?.getBoundingClientRect() ?? null,
      header() {
        const boxOf = (element: Element) => element.getBoundingClientRect();
        // The hint and the return text take turns, and what is beside them on the right is theirs too.
        const [hinted, returns] = [hint.current!, returnText.current!].map(boxOf);
        const side = { left: Math.min(hinted.left, returns.left), right: Infinity, top: hinted.top, bottom: Math.max(hinted.bottom, returns.bottom) };
        const age = ageText.current!;
        return [side, ...[...captionText.current!.parentElement!.children].map(boxOf), ...(Number(age.style.opacity) > 0 ? [boxOf(age)] : [])];
      },
    });
    things.current = laid;
    const started = startInstrument(canvas.current, returnText.current, laid, {
      // Straight to the page: it changes as often as every frame while you travel.
      onCaption: (text) => {
        if (captionText.current) captionText.current.textContent = text;
      },
      onAge: (name, strength) => {
        if (!ageText.current) return;
        const text = strength > 0 ? name : "";
        if (ageText.current.textContent !== text) ageText.current.textContent = text;
        ageText.current.style.opacity = String(strength);
      },
      onAway: setAway,
      onMoved(how) {
        const hint = shownBy(how, hintNow.current);
        if (hint) learn(hint);
      },
      // Words too long for their room take the finger themselves, but not between them and beside them.
      scrolls(y) {
        const words = screen.current?.querySelector(`:not([inert]) > * > .${openedStyles.scrolls} .${openedStyles.text} > *`);
        return words ? y >= words.getBoundingClientRect().top : false;
      },
    });
    instrument.current = started;
    // A sentence about signing in stands where history may be. It has no height while there is nothing to say.
    const message = screen.current!.querySelector("[data-message]");
    const messages = new ResizeObserver(() => {
      const { height, bottom } = message!.getBoundingClientRect();
      laid.setMessage(height > 0 ? bottom : null);
    });
    if (message) messages.observe(message);
    return () => {
      messages.disconnect();
      started?.stop();
      laid.stop();
      instrument.current = things.current = null;
    };
  }, [setOpenIds, learn]);

  useEffect(() => instrument.current?.setSoundOn(soundOn), [soundOn]);
  useEffect(() => things.current?.setOwn(userId, own, onLine, coming, mine && loaderFor(mine, (id) => latest.current?.get(id))), [userId, own, onLine, coming, mine]);
  useEffect(() => things.current?.setHistoryOn(historyOn), [historyOn]);
  useSeenScreen(screen, composing);
  useEffect(() => things.current?.setOpen(open.map(({ id }) => id)), [open]);
  useEffect(() => things.current?.setSpread(spreading && spread ? spread.ids : null), [spread, spreading]);
  useEffect(() => {
    if (introGone) instrument.current?.reveal();
  }, [introGone]);

  const onIntroSeen = useCallback(() => setLive(true), []);
  const onIntroGone = useCallback(() => setIntroGone(true), []);
  const onComposing = useCallback((on: boolean) => {
    // At once, before the line goes anywhere: this is the view they come back to.
    things.current?.setComposing(on);
    setComposing(on);
    if (!on) beganThere.current = false;
  }, []);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const close = useCallback(() => setOpenIds([]), [setOpenIds]);
  const onCover = useCallback((share: number) => {
    // Long words scroll up over the line, and it makes way for them.
    if (canvas.current) canvas.current.style.opacity = String(1 - 0.92 * share);
    things.current?.setCovered(share);
  }, []);
  const onTiming = useCallback((timing: EntryTiming | null, each?: readonly EntryTiming[]) => things.current?.setDraft(timing, each), []);
  const onNoted = useCallback((on: boolean) => {
    things.current?.setNoted(on);
    setNoted(on);
  }, []);
  const onSaved = useCallback((placed: { id: string; timing: EntryTiming }[]) => {
    player.touch();
    if (beganThere.current) learn("add");
    const { id, timing } = placed.at(-1)!;
    things.current?.place(id, timing, covering(placed.map((one) => one.timing), { zones: intlZones, now: fromUnixMs(Date.now()) }) ?? timing, placed.length > 1);
  }, [learn]);
  const closePhoto = useCallback(() => setPhoto(null), []);
  const isOpen = open.length > 0 || spreading;
  // It stays as it was while it fades.
  const [closing, setClosing] = useState(CLOSES.anywhere);
  const closes = spreading ? CLOSES.here : CLOSES.anywhere;
  if (isOpen && closing !== closes) setClosing(closes);
  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
  const photos = (photo && album.photos.get(photo.entryId)) || [];

  // Photos on their way count, and so does anything the corner speaks of.
  const isEmpty = mine !== null && isRead && entries.size === 0 && album.sending.length === 0 && !noted;
  // The dot asks already.
  const next = nextHint(known, { historyOn, canAdd: mine !== null && !isEmpty });
  useEffect(() => {
    hintNow.current = next;
  }, [next]);

  function toggleSound() {
    remember("sound-off", soundOn);
    setSoundOn(!soundOn);
  }

  function toggleHistory() {
    remember("history-off", historyOn);
    setHistoryOn(!historyOn);
    // An opened piece of history goes with it, and what is theirs stays open under the page.
    if (open.some(({ entry }) => !entry)) setOpenIds([]);
  }

  return (
    <div ref={screen} className={`${styles.screen} ${composing ? styles.composing : ""}`}>
      <canvas ref={canvas} className={styles.stage} aria-hidden="true" />
      <header className={styles.header} inert={menuOpen}>
        <h1 className={styles.wordmark}>Kairoscope</h1>
        <p className={styles.caption}>
          <span ref={captionText} className={pointed ? styles.gone : ""} />
          {pointed && <span className={styles.pointed}>{formatGiven(pointed, locale)}</span>}
        </p>
        <p ref={ageText} className={`${styles.age} ${pointed ? styles.unsaid : ""} ${noted ? styles.givesWay : ""}`} />
      </header>

      {/* Out of reach behind the intro, for a keyboard or VoiceOver too. */}
      <div className={styles.around} inert={!live || composing || menuOpen}>
        {/* Keyed by person, so nothing of one is left fading out in front of the next. */}
        <Opened
          key={userId}
          things={open}
          spread={spreadOut}
          more={({ id, entry }) => entry && (
            <OwnPhotos key={`${id} ${cameBy}`} entry={entry} chosen={chosen && idInRow(chosen)} onOpenPhoto={(photoId) => setPhoto({ entryId: id, id: photoId })} />
          )}
          foot={({ id, entry }) => entry && (
            <OwnActions
              key={id}
              entry={entry}
              onChange={() => {
                close();
                adding.current?.edit(entry);
              }}
            />
          )}
          onPick={(id) => {
            player.touch();
            setOpenIds([id]);
          }}
          onClose={close}
          onCover={onCover}
        />
        {/* One row, one thing to do next: how to move at the present, how to return away from it. */}
        <button
          ref={returnText}
          type="button"
          className={`${styles.chip} ${styles.return} ${away && !isOpen ? styles.visible : ""}`}
          inert={!away || isOpen}
          onClick={() => instrument.current?.returnToNow()}
        >
          <span>double-tap to return</span> <span>to the present moment</span>
        </button>
        <button
          type="button"
          className={`${styles.chip} ${styles.return} ${styles.close} ${isOpen ? styles.visible : ""}`}
          inert={!isOpen}
          onClick={close}
        >
          <span>{closing}</span>
        </button>
        <HintRow ref={hint} hint={next} hidden={away || isOpen} />
        <p className={`${styles.first} ${isEmpty && introGone && !away && !isOpen ? "" : styles.gone}`}>{isEmpty && FIRST}</p>

        <div ref={floor} className={styles.floor} />

        <Account account={account} />
      </div>
      <div inert={!live || menuOpen}>
        <Adding
          ref={adding}
          hidden={isOpen || menuOpen}
          looking={() => (away ? (things.current?.lookingAt() ?? null) : null)}
          onComposing={onComposing}
          onTiming={onTiming}
          onNoted={onNoted}
          onSaved={onSaved}
          onOpen={(id) => things.current?.visit(id)}
          onOpenPhoto={(entryId, id) => setPhoto({ entryId, id })}
        />
      </div>
      {photo && mine && (
        <Viewer key={photo.id} photos={photos} start={photo.id} album={mine.album} client={mine.photos} onClose={closePhoto} />
      )}
      <Menu
        open={menuOpen}
        hidden={!live || (composing && !menuOpen)}
        onOpen={openMenu}
        onClose={closeMenu}
        settings={[
          { name: "Ticking", isOn: soundOn, onChange: toggleSound },
          { name: "History", isOn: historyOn, onChange: toggleHistory },
        ]}
        account={account}
      />
      {!introGone && <Intro onSeen={onIntroSeen} onGone={onIntroGone} />}
    </div>
  );
}

/**
 * One thing to try, at the present. It keeps its room when there is nothing to say, since the way back takes turns with it
 * and what is on the line must not move.
 */
function HintRow({ ref, hint, hidden }: { ref: Ref<HTMLParagraphElement>; hint: Hint | null; hidden: boolean }) {
  const [said, setSaid] = useState(hint);
  useEffect(() => {
    if (said === hint) return;
    const timer = setTimeout(() => setSaid(hint), said ? HINT_FADES_MS : 0);
    return () => clearTimeout(timer);
  }, [said, hint]);
  return (
    <p ref={ref} className={`${styles.hint} ${hidden || !said || said !== hint ? styles.gone : ""}`}>
      <span>{said && HINTS[said]}</span>
    </p>
  );
}
