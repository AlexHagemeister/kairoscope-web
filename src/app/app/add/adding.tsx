import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { MAX_NAME_LENGTH, type Entry } from "@/core/entry";
import { fromUnixMs, givenAt, type EntryTiming, type GivenDate } from "@/core/time";
import { deviceZone } from "@/core/time/intl-zones";
import type { Unsaved } from "../../entries-client";
import { useAlbum, usePerson, type Mine } from "../person";
import { forgetIntent, forgetLater, goSignIn, notesForLater, rememberIntent, takeIntent } from "../sign-in";
import styles from "./add.module.css";
import { Composer, type ComposerHandle, type Start } from "./composer";
import { isRepeat } from "./deliberate";

const COPY = {
  invite: "Sign in to put your own life on the line.",
  signIn: "sign in",
  notNow: "not now",
  saved: "On the line.",
};
/**
 * What the "+" means while the person is looking at the past: always just now, since holding the line
 * already adds there. True makes it mean the time in the middle of the screen, as it did at first.
 */
const PLUS_ADDS_THERE: boolean = false;
/** How long the line says that something was kept. */
const SAID_MS = 4000;

export interface AddingHandle {
  /** Adds something where a finger pointed. While something is being added already, it says when. */
  at(date: GivenDate): void;
  edit(entry: Entry): void;
}

interface Props {
  ref: Ref<AddingHandle>;
  /** Something else has the screen. */
  hidden: boolean;
  /** When the person is looking at, or null at the present. */
  looking(): GivenDate | null;
  onComposing(on: boolean): void;
  onTiming(timing: EntryTiming | null): void;
  onSaved(entry: Entry): void;
  onOpen(entryId: string): void;
  onOpenPhoto(entryId: string, photoId: string): void;
}

const now = () => givenAt(fromUnixMs(Date.now()), "minute", deviceZone, Intl.DateTimeFormat().resolvedOptions().timeZone);

/** The button in the corner, what it opens, and a word there about what is not on the line yet. */
export function Adding({ ref, hidden, looking, onComposing, onTiming, onSaved, onOpen, onOpenPhoto }: Props) {
  const { where, unreached, userId, entries, mine } = usePerson();
  const isOut = where === "out" && !unreached;
  const album = useAlbum(mine?.album);
  /** What is open, and whose it is. Someone else signing in closes it, and what was typed is kept for its owner. */
  const [composing, setComposing] = useState<{ start: Start; key: string; userId: string | null; mine: Mine | null } | null>(null);
  const [inviting, setInviting] = useState<{ timing: EntryTiming; now: boolean } | null>(null);
  /** What was typed and not kept, and whose it is: nobody else is shown it. */
  const [drafts, setDrafts] = useState<{ of: Mine | null; all: Unsaved[] }>({ of: null, all: [] });
  const waiting = mine && drafts.of === mine ? drafts.all : [];
  /** Closed for later before it was known whose they are. They can be opened once that is. */
  const [unowned, setUnowned] = useState(notesForLater);
  const [problem, setProblem] = useState<string | null>(null);
  const [saidSaved, setSaidSaved] = useState(false);
  const composer = useRef<ComposerHandle>(null);
  const button = useRef<HTMLButtonElement>(null);
  const focusPlus = useRef(false);
  const holder = useRef<HTMLDivElement>(null);

  // Known a moment after the composer opened, or the same person again after being signed out.
  if (composing && mine && composing.mine !== mine && (!composing.userId || composing.userId === userId)) setComposing({ ...composing, mine, userId });
  if (composing?.userId && userId && composing.userId !== userId) setComposing(null);
  if (inviting && where === "in") setInviting(null);

  const isOpen = composing !== null || inviting !== null;
  useEffect(() => onComposing(isOpen), [isOpen, onComposing]);
  useEffect(() => {
    if (!composing) onTiming(null);
  }, [composing, onTiming]);

  const lookForWaiting = useCallback(() => setDrafts({ of: mine, all: mine?.entries.unsaved() ?? [] }), [mine]);

  function begin(start: Start, type: boolean) {
    // At once, because a phone opens its keyboard only for a field focused within the touch itself.
    flushSync(() => {
      setSaidSaved(false);
      setComposing({ start, key: crypto.randomUUID(), userId, mine });
    });
    if (type) holder.current?.querySelector<HTMLElement>("[data-name]")?.focus({ preventScroll: true });
    else holder.current?.focus({ preventScroll: true });
  }
  function add(date: GivenDate | null, chosen: boolean) {
    const timing: EntryTiming = { start: date ?? now(), end: null };
    if (isOut) setInviting({ timing, now: !date });
    else begin({ base: null, timing, chosen, now: !date }, true);
  }
  function resume(unsaved: Unsaved) {
    // What the line has now may be newer than what the draft was made from. Saving finds that out.
    begin({ base: unsaved.base, timing: unsaved.content.timing, chosen: unsaved.chosen ?? true, unsaved }, false);
  }

  useImperativeHandle(ref, () => ({
    at(date) {
      if (composing) composer.current?.point(date);
      else if (!hidden && where !== "none") add(date, true);
    },
    edit: (entry) => begin({ base: entry, timing: entry.timing, chosen: true }, false),
  }));

  // Back from signing in, to what they were about to do.
  useEffect(() => {
    if (!mine) return;
    for (const { name = "", timing, words, when, chosen } of notesForLater()) {
      const content = { name: name.slice(0, MAX_NAME_LENGTH), timing, ...(words?.trim() && { words }) };
      mine.entries.keep({ id: crypto.randomUUID(), content, base: null, when, chosen });
    }
    forgetLater();
    // Its owner may sign out, and it is not to be shown after that.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUnowned([]);
    const intent = takeIntent();
    if (!intent) return;
    const name = intent.name?.slice(0, MAX_NAME_LENGTH) ?? "";
    const draft = intent.draft && mine.entries.unsaved().find((one) => one.draft === intent.draft);
    const start: Start | null = draft
      ? { base: draft.base, timing: draft.content.timing, chosen: draft.chosen ?? true, unsaved: draft }
      : intent.draft ? null
      : { base: null, timing: intent.now ? { start: now(), end: null } : intent.timing, chosen: intent.chosen ?? !intent.now, now: intent.now, name, words: intent.words, when: intent.when };
    // One that is open already holds the same words.
    if (start) setComposing((open) => open ?? { start, key: crypto.randomUUID(), userId, mine });
  }, [mine, userId]);
  // After what came back above, and again whenever entries change: erasing one erases what was typed for it.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => lookForWaiting(), [lookForWaiting, entries]);

  useEffect(() => {
    if (!saidSaved) return;
    const timer = setTimeout(() => setSaidSaved(false), SAID_MS);
    return () => clearTimeout(timer);
  }, [saidSaved]);

  function closed() {
    setComposing(null);
    setUnowned(notesForLater());
    lookForWaiting();
    focusPlus.current = true;
  }
  // The corner is out of reach until it is drawn again.
  useEffect(() => {
    if (isOpen || !focusPlus.current) return;
    focusPlus.current = false;
    button.current?.focus({ preventScroll: true });
  }, [isOpen]);

  async function signIn() {
    if (inviting) rememberIntent(inviting);
    const failed = await goSignIn(setProblem);
    if (failed) forgetIntent();
    setProblem(failed);
  }

  // One thing at a time in the corner, the most pressing first.
  const stuck = album.sending.find((one) => one.problem);
  const moving = album.sending.length;
  const lost = album.lost.find(({ entryId }) => entries.has(entryId));
  const [draft, ...others] = waiting;
  const corner: { text: string; opens?: string; resumes?: Unsaved } | null =
    stuck ? { text: "a photo was not added", opens: stuck.entryId }
    : moving ? { text: `adding ${countOf(moving)}, stay here`, opens: album.sending[0].entryId }
    : lost ? { text: `${countOf(lost.count)} not added to “${short(entries.get(lost.entryId)!.name)}”`, opens: lost.entryId }
    : draft ? { text: notKept({ ...draft.content, when: draft.when, photos: draft.photos }, others.length), resumes: draft }
    : !mine && unowned.length > 0 ? { text: notKept(unowned[0], unowned.length - 1) }
    : saidSaved ? { text: COPY.saved }
    : null;
  function follow() {
    if (corner?.resumes) resume(corner.resumes);
    if (!corner?.opens) return;
    if (corner.opens === lost?.entryId && !moving) mine?.album.forgetLost(lost.entryId);
    onOpen(corner.opens);
  }

  return (
    <div ref={holder} tabIndex={-1} className={styles.holder}>
      {(where === "in" || where === "out" || where === "asking") && (
        <div className={`${styles.corner} ${hidden || isOpen ? styles.away : ""}`} inert={hidden || isOpen}>
          <p role="status">
            {corner && (corner.opens || corner.resumes ? <button type="button" onClick={follow}><span>{corner.text}</span></button> : <span>{corner.text}</span>)}
          </p>
          <button
            ref={button}
            type="button"
            className={styles.plus}
            aria-label="add to the line"
            // Not for a finger still tapping through the intro there.
            onClick={(event) => !isRepeat(event.nativeEvent) && add(PLUS_ADDS_THERE ? looking() : null, false)}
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
      {composing && (
        <Composer
          key={composing.key}
          ref={composer}
          start={composing.start}
          mine={composing.mine}
          out={isOut}
          entries={entries}
          onTiming={onTiming}
          onOpenPhoto={onOpenPhoto}
          onSaved={(entry) => {
            closed();
            setSaidSaved(true);
            onSaved(entry);
          }}
          onClose={closed}
        />
      )}
    </div>
  );
}

const countOf = (photos: number) => (photos === 1 ? "1 photo" : `${photos} photos`);
const short = (text: string) => (text.length > 24 ? `${text.slice(0, 22).trimEnd()}…` : text);
const notKept = ({ name, words, when, photos = 0 }: { name?: string; words?: string; when?: string; photos?: number }, others: number) =>
  `not kept yet: “${short(name?.trim() || words?.trim() || when || (photos > 0 ? countOf(photos) : "no name"))}”${others > 0 ? `, and ${others} more` : ""}`;
