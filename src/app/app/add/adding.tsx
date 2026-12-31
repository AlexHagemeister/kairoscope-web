import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { isBare, lineName, type Entry } from "@/core/entry";
import { fromUnixMs, givenAt, type EntryTiming, type GivenDate } from "@/core/time";
import { deviceZone } from "@/core/time/intl-zones";
import { createEntriesClient, type Unsaved } from "../../entries-client";
import { NO_ENTRY } from "../album";
import { useErasing } from "../erasing";
import { useAlbum, usePerson, type Mine } from "../person";
import { player } from "../player";
import { goSignIn } from "../sign-in";
import {
  forgetIntent, forgetNote, leaveIntent, likelyPerson, notes as notesHere, rememberIntent, takeIntent, type Note, type Typed,
} from "../typed-early";
import styles from "./add.module.css";
import { Deliberate, DOUBLE_TAP_MS, isRepeat } from "./deliberate";
import { cannotWords, countOf } from "./counts";
import { onlyPhotos } from "./on-its-way";
import { Composer, type ComposerHandle, type Early, type Start } from "./composer";

const COPY = {
  invite: "Sign in to put your own life on the line.",
  signIn: "sign in",
  notNow: "not now",
  saved: "On the line.",
  whose: (when: string) => `Something was written on this phone while nobody was signed in, on ${when}. Is it yours?`,
  isMine: "it is mine",
  notMine: "it is not mine",
  someones: "something is not kept yet. Is it yours?",
  waits: "words wait here until you sign in",
  stop: "stop",
  goOn: "go on",
  again: "try again",
  leaveOut: "leave them out",
  leaveItOut: "leave it out",
  notStored: (one: boolean) => (one ? "It cannot be stored right now." : "They cannot be stored right now."),
  notWorking: "Kairoscope is not working right now.",
  undated: (one: boolean) => (one ? "has no date" : "have no date"),
};
/**
 * What the "+" means while the person is looking at the past: always just now, since a tap on the
 * line adds there. True makes it mean the time in the middle of the screen, as it did at first.
 */
const PLUS_ADDS_THERE: boolean = false;
/**
 * Whether the "+" is on the screen, beside a tap on the line and on the dot. The other answer is at /app?plus=no.
 * Without it a voice and a keyboard still find it, since they cannot tap the line.
 */
const HAS_PLUS: boolean = true;
const hasPlus = () => HAS_PLUS && new URLSearchParams(location.search).get("plus") !== "no";
/** How long the line says that something was kept. */
const SAID_MS = 4000;

export interface AddingHandle {
  /** Adds something where a finger pointed. While something is being added already, it says when. */
  at(date: GivenDate): void;
  /** Whether a tap on the line would begin something. */
  canBegin(): boolean;
  /**
   * A tap on the line, or on the dot when null. It opens at once. A keyboard comes with `mayType`, and nothing here
   * takes a touch until `mayTouch`: before it can be seen, a finger means what stood there. True when it began something.
   */
  tap(date: GivenDate | null): boolean;
  mayType(): void;
  mayTouch(): void;
  /** Nothing has been said yet, so `takeBack` loses nothing. */
  isUntouched(): boolean;
  takeBack(): void;
  edit(entry: Entry): void;
}

interface Props {
  ref: Ref<AddingHandle>;
  /** Something else has the screen. */
  hidden: boolean;
  /** When the person is looking at, or null at the present. */
  looking(): GivenDate | null;
  onComposing(on: boolean): void;
  onTiming(timing: EntryTiming | null, each?: readonly EntryTiming[]): void;
  /** The corner says something, or no longer does. */
  onNoted(on: boolean): void;
  /** Several when photos were put there by themselves. */
  onSaved(entries: { id: string; timing: EntryTiming }[]): void;
  onOpen(entryId: string): void;
  onOpenPhoto(entryId: string, photoId: string): void;
}

const now = () => givenAt(fromUnixMs(Date.now()), "minute", deviceZone, Intl.DateTimeFormat().resolvedOptions().timeZone);

/** The button in the corner, if there is one, what it opens, and a word there about what is not on the line yet. */
export function Adding({ ref, hidden, looking, onComposing, onTiming, onNoted, onSaved, onOpen, onOpenPhoto }: Props) {
  const { where, unreached, userId, entries, mine } = usePerson();
  const isOut = where === "out" && !unreached;
  const album = useAlbum(mine?.album);
  /** What is open, and whose it is. Someone else signing in closes it, and what was typed is kept for its owner. */
  const [composing, setComposing] = useState<{ start: Start; key: string; userId: string | null; mine: Mine | null; early: Early | null } | null>(null);
  const [inviting, setInviting] = useState<{ timing: EntryTiming; now: boolean } | null>(null);
  /** What was typed and not kept, and whose it is: nobody else is shown it. */
  const [drafts, setDrafts] = useState<{ of: Mine | null; all: Unsaved[] }>({ of: null, all: [] });
  /** What is open began with a tap on the line: just now, or a keyboard may come, or it can be touched too. */
  const [byTap, setByTap] = useState<"fresh" | "typing" | "settled" | null>(null);
  const isErasing = useErasing();
  const [isPlusSeen] = useState(hasPlus);
  // What is being erased takes what was typed for it along.
  const waiting = mine && drafts.of === mine ? drafts.all.filter(({ id }) => !isErasing(id).busy) : [];
  /** Closed for later on this page before it was known whose they are. They can be opened once that is. */
  const [early, setEarly] = useState<Typed[]>([]);
  /** What the phone cannot name an owner for. Nobody is shown what it says before they say that it is theirs. */
  const [notes, setNotes] = useState(notesHere);
  /** What this person said is not theirs. It is asked again on the next visit, since a slip must not lose anything. */
  const [passed, setPassed] = useState<{ of: string | null; ids: string[] }>({ of: null, ids: [] });
  const ownerless = passed.of === userId ? notes.filter(({ id }) => !passed.ids.includes(id)) : notes;
  const [claiming, setClaiming] = useState<Note | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The entry it says of that it is on the line. */
  const [saidSaved, setSaidSaved] = useState<string | null>(null);
  const composer = useRef<ComposerHandle>(null);
  const button = useRef<HTMLButtonElement>(null);
  const focusPlus = useRef(false);
  const holder = useRef<HTMLDivElement>(null);

  // Known a moment after the composer opened, or the same person again after being signed out.
  if (composing && mine && composing.mine !== mine && (!composing.userId || composing.userId === userId)) setComposing({ ...composing, mine, userId });
  if (composing?.userId && userId && composing.userId !== userId) setComposing(null);
  if (inviting && where === "in") setInviting(null);
  if (claiming && !mine) setClaiming(null);

  const openKey = useRef<string>(undefined);
  useEffect(() => {
    openKey.current = composing?.key;
  });
  const isOpen = composing !== null || inviting !== null || claiming !== null;
  useEffect(() => onComposing(isOpen), [isOpen, onComposing]);
  useEffect(() => {
    if (!composing) onTiming(null);
  }, [composing, onTiming]);

  const lookForWaiting = useCallback(() => {
    setDrafts({ of: mine, all: mine?.entries.unsaved() ?? [] });
    setNotes(notesHere());
  }, [mine]);

  function begin(start: Start, type: boolean, isTap = false) {
    // Not known yet, or not reached: what is typed is most likely by whoever was here last.
    const likely = userId ?? likelyPerson();
    // At once, because a phone opens its keyboard only for a field focused within the touch itself.
    flushSync(() => {
      setSaidSaved(null);
      setByTap(isTap ? "fresh" : null);
      setComposing({ start, key: crypto.randomUUID(), userId: likely, mine, early: likely ? createEntriesClient({ userId: likely }) : null });
    });
    if (type) holder.current?.querySelector<HTMLElement>("[data-name]")?.focus({ preventScroll: true });
    else holder.current?.focus({ preventScroll: true });
  }
  function add(date: GivenDate | null, chosen: boolean, isTap = false) {
    const timing: EntryTiming = { start: date ?? now(), end: null };
    if (isOut) flushSync(() => {
      setByTap(isTap ? "fresh" : null);
      setInviting({ timing, now: !date });
    });
    else begin({ base: null, timing, chosen, now: !date }, true, isTap);
  }
  const canBegin = !isOpen && !hidden && where !== "none";
  function resume(seen: Unsaved) {
    // An answer may have come since the corner looked.
    const unsaved = mine?.entries.unsaved().find(({ draft }) => draft === seen.draft) ?? seen;
    // What the line has now may be newer than what the draft was made from. Saving finds that out.
    begin({ base: unsaved.base, timing: unsaved.content.timing, chosen: unsaved.chosen ?? true, unsaved }, false);
  }

  useImperativeHandle(ref, () => ({
    at(date) {
      if (composing) composer.current?.point(date);
      else if (!hidden && where !== "none") {
        player.touch();
        add(date, true);
      }
    },
    canBegin: () => canBegin,
    tap(date) {
      if (!canBegin) return false;
      // First, since opening takes a moment.
      player.touch();
      add(date, date !== null, true);
      return true;
    },
    mayType: () => setByTap((is) => is && "typing"),
    mayTouch: () => setByTap((is) => is && "settled"),
    isUntouched: () => composer.current?.isBlank() ?? true,
    takeBack() {
      // At once, so that the line is free to go home.
      flushSync(() => {
        setComposing(null);
        setInviting(null);
        setByTap(null);
      });
    },
    // One that says nothing was opened to say something.
    edit: (entry) => begin({ base: entry, timing: entry.timing, chosen: true }, isBare(entry)),
  }));

  // Back from signing in, to what they were about to do.
  useEffect(() => {
    if (!mine) return;
    // They are kept with everything else of theirs, or are notes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEarly([]);
    const intent = takeIntent();
    // The composer they left it in is still open, and holds the same words.
    if (!intent || (intent.note && intent.note === openKey.current)) return;
    const timing: EntryTiming = intent.now ? { start: now(), end: null } : intent.timing;
    const draft = intent.typed ? adopt(mine, { ...intent.typed, timing })
      : intent.draft && mine.entries.unsaved().find((one) => one.draft === intent.draft);
    if (intent.draft && !draft) return;
    const start: Start = draft
      ? { base: draft.base, timing: draft.content.timing, chosen: draft.chosen ?? true, now: intent.now, unsaved: draft }
      : { base: null, timing, chosen: intent.chosen ?? !intent.now, now: intent.now };
    // When another is open by now, what they typed waits in the corner.
    setComposing((open) => open ?? { start, key: crypto.randomUUID(), userId, mine, early: null });
  }, [mine, userId]);
  const isComposing = composing !== null;
  useEffect(() => {
    if (isOut && !isComposing) leaveIntent();
  }, [isOut, isComposing]);
  // After what came back above, and again whenever entries change: erasing one erases what was typed for it.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => lookForWaiting(), [lookForWaiting, entries]);

  useEffect(() => {
    if (!saidSaved) return;
    const timer = setTimeout(() => setSaidSaved(null), SAID_MS);
    return () => clearTimeout(timer);
  }, [saidSaved]);

  function closed(later?: Typed) {
    setComposing(null);
    if (later && !mine) setEarly([...early, later]);
    lookForWaiting();
    focusPlus.current = true;
  }
  // The corner is out of reach until it is drawn again.
  useEffect(() => {
    if (isOpen || !focusPlus.current) return;
    focusPlus.current = false;
    // One that is not on the screen would show itself, as it does for a keyboard.
    (isPlusSeen ? button : holder).current?.focus({ preventScroll: true });
  }, [isOpen, isPlusSeen]);

  function claim(note: Note) {
    if (!mine) return;
    const draft = adopt(mine, note.typed);
    forgetNote(note.id);
    setClaiming(null);
    resume(draft);
  }
  function disown(note: Note) {
    setPassed({ of: userId, ids: [...(passed.of === userId ? passed.ids : []), note.id] });
    setClaiming(null);
    focusPlus.current = true;
  }

  async function signIn() {
    if (inviting) rememberIntent(inviting);
    const failed = await goSignIn(setProblem);
    if (failed) forgetIntent();
    setProblem(failed);
  }

  // One thing at a time in the corner, the most pressing first.
  const { going, about } = album;
  const stuck = album.sending.find(({ turn }) => turn === "failed");
  const moving = about.length;
  useAwake(moving > 0 && going === "on");
  // Photos by themselves are one number, wherever each was going.
  const lostAlone = album.lost.filter(({ entryId, count }) => count > 0 && (entryId === NO_ENTRY || isBare(entries.get(entryId) ?? { name: "?" })));
  const lostCount = lostAlone.reduce((sum, { count }) => sum + count, 0);
  const lost = album.lost.find(({ entryId }) => entries.has(entryId) && !isBare(entries.get(entryId)!));
  const lostFrom = lost && entries.get(lost.entryId);
  const [draft, ...others] = waiting;
  // Where several photos by themselves are going is all over the line, so there is nowhere to go to.
  const opens = moving > 0 && (moving === 1 || !about[0].bare) ? about[0].entryId : undefined;
  const left = countOf(moving);
  const corner: { text: string; opens?: string; does?: "read" | "pick again"; resumes?: Unsaved; claims?: Note; actions?: "stop" | "go on" | "again" } | null =
    going === "refused" ? { text: `${left} not added. ${album.no === "not_stored" ? COPY.notStored(moving === 1) : COPY.notWorking}`, opens, actions: "again" }
    : going === "stopped" ? { text: `${left} waiting`, opens, actions: "go on" }
    : going === "waiting" ? { text: `${left} waiting, stay here`, opens, actions: moving > 1 ? "stop" : undefined }
    : moving ? { text: `adding ${left}, stay here`, opens, actions: moving > 1 ? "stop" : undefined }
    : stuck ? { text: "a photo was not added", opens: stuck.entryId }
    : album.cannot.length > 0 ? { text: cannotWords(album.cannot), does: "read" }
    : lostCount > 0 ? { text: `${countOf(lostCount)} not added`, does: "pick again" }
    : lost && lostFrom ? { text: `${countOf(lost.count)} not added to “${short(lineName(lostFrom))}”`, does: "read", opens: lostFrom.id }
    : draft ? { text: draftWords(draft, others.length), resumes: draft }
    : !mine && early.length > 0 ? { text: notKept(early[0], early.length - 1) }
    : where === "out" && ownerless.length > 0 ? { text: COPY.waits }
    : saidSaved && entries.has(saidSaved) && (album.photos.has(saidSaved) || !isBare(entries.get(saidSaved)!)) ? { text: COPY.saved }
    : mine && ownerless.length > 0 ? { text: COPY.someones, claims: ownerless[0] }
    : null;
  const isNoted = corner !== null;
  useEffect(() => onNoted(isNoted), [isNoted, onNoted]);
  /** Photos do not outlive a page, so what never came has to be picked again. What did come is not added twice. */
  function pickAgain() {
    const marks = lostAlone.flatMap(({ marks }) => marks ?? []);
    mine?.album.forgetLost(lostAlone.map(({ entryId }) => entryId));
    begin({ base: null, timing: { start: now(), end: null }, chosen: false, now: true, gone: lostCount, marks }, false);
  }
  function follow() {
    if (corner?.resumes) resume(corner.resumes);
    if (corner?.claims) setClaiming(corner.claims);
    if (corner?.does === "pick again") pickAgain();
    if (corner?.does === "read") {
      if (album.cannot.length > 0) mine?.album.forgetCannot();
      else if (lost) mine?.album.forgetLost([lost.entryId]);
    }
    if (corner?.opens) onOpen(corner.opens);
  }

  return (
    <div ref={holder} tabIndex={-1} className={styles.holder} data-by-tap={(isOpen && byTap) || undefined}>
      {(where === "in" || where === "out" || where === "asking") && (
        <div className={`${styles.corner} ${hidden || isOpen ? styles.away : ""}`} inert={hidden || isOpen}>
          {/* A voice says what comes into it, but not every step of a count. */}
          <div role="status" aria-live={moving > 0 && going === "on" ? "off" : "polite"} className={styles.tells} data-tells>
            {corner && (corner.opens || corner.does || corner.resumes || corner.claims ? <button type="button" onClick={follow}><span>{corner.text}</span></button> : <span>{corner.text}</span>)}
            {corner?.actions && (
              <div key={corner.actions}>
                <button type="button" onClick={() => (corner.actions === "stop" ? mine?.album.stopSending() : mine?.album.goOn())}>
                  <span>{corner.actions === "stop" ? COPY.stop : corner.actions === "go on" ? COPY.goOn : COPY.again}</span>
                </button>
                {corner.actions !== "stop" && <Deliberate onClick={() => { setSaidSaved(null); mine?.album.leaveOut(); }}><span>{moving === 1 ? COPY.leaveItOut : COPY.leaveOut}</span></Deliberate>}
              </div>
            )}
          </div>
          <button
            ref={button}
            type="button"
            data-plus={isPlusSeen || undefined}
            className={`${styles.plus} ${isPlusSeen ? "" : styles.unseen}`}
            aria-label="add to the line"
            // It comes back to where something else was being tapped.
            onClick={({ nativeEvent }) => {
              if (isRepeat(nativeEvent, DOUBLE_TAP_MS)) return;
              add(PLUS_ADDS_THERE ? looking() : null, false);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5v11M6.5 12h11" /></svg>
          </button>
        </div>
      )}
      {inviting && (
        <section role="dialog" aria-label={COPY.invite} className={styles.invite}>
          <p>{COPY.invite}</p>
          <div>
            <button type="button" onClick={() => { setInviting(null); setProblem(null); }}><span>{COPY.notNow}</span></button>
            <button type="button" className={styles.main} onClick={() => void signIn()}><span>{COPY.signIn}</span></button>
          </div>
          <p role="status" className={styles.inviteSays}>{problem ?? ""}</p>
        </section>
      )}
      {claiming && (
        <section role="dialog" aria-label={COPY.whose(whenWritten(claiming))} className={styles.invite}>
          <p>{COPY.whose(whenWritten(claiming))}</p>
          <div>
            <button type="button" onClick={() => disown(claiming)}><span>{COPY.notMine}</span></button>
            <button type="button" className={styles.main} onClick={() => claim(claiming)}><span>{COPY.isMine}</span></button>
          </div>
        </section>
      )}
      {composing && (
        <Composer
          key={composing.key}
          ref={composer}
          start={composing.start}
          waitsToType={byTap === "fresh"}
          mine={composing.mine}
          note={composing.key}
          early={composing.early}
          out={isOut}
          entries={entries}
          onTiming={onTiming}
          onOpenPhoto={onOpenPhoto}
          onSaved={(saved) => {
            closed();
            setSaidSaved(saved[0].id);
            onSaved(saved);
          }}
          onClose={closed}
        />
      )}
    </div>
  );
}

/** Hundreds of photos take a while, and a phone that goes to sleep stops sending them. */
function useAwake(isWanted: boolean) {
  useEffect(() => {
    if (!isWanted || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let isOver = false;
    const ask = async () => {
      if (document.hidden) return;
      try {
        const got = await navigator.wakeLock.request("screen");
        if (isOver) void got.release();
        else lock = got;
      } catch {
        // Such as with little battery left. Then it sends for as long as the screen is on.
      }
    };
    void ask();
    // The phone takes it back whenever the page is left.
    document.addEventListener("visibilitychange", ask);
    return () => {
      isOver = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, [isWanted]);
}

/** What was typed before it was known whose it is becomes a draft of this person's. */
function adopt(mine: Mine, { name = "", words, timing, ...typed }: Typed): Unsaved {
  const content = { name, timing, ...(words?.trim() && { words }) };
  return mine.entries.keep({ id: crypto.randomUUID(), content, base: null, ...typed });
}
const whenWritten = ({ at }: Note) =>
  new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at);
const short = (text: string) => (text.length > 24 ? `${text.slice(0, 22).trimEnd()}…` : text);
/** Photos that only wait for a date are still here, and that is what there is to say of them. */
const draftWords = (draft: Unsaved, others: number) => {
  const waiting = onlyPhotos(draft);
  return waiting ? `${countOf(waiting)} ${COPY.undated(waiting === 1)}${more(others)}` : notKept({ ...draft.content, when: draft.when, photos: draft.photos }, others);
};
const more = (others: number) => (others > 0 ? `, and ${others} more` : "");
const notKept = ({ name, words, when, photos = 0 }: { name?: string; words?: string; when?: string; photos?: number }, others: number) =>
  `not kept yet: “${short(name?.trim() || words?.trim() || when || (photos > 0 ? countOf(photos) : "no name"))}”${more(others)}`;
