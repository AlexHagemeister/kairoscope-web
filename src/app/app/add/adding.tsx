import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { MAX_NAME_LENGTH, type Entry } from "@/core/entry";
import { fromUnixMs, givenAt, type EntryTiming, type GivenDate } from "@/core/time";
import { deviceZone } from "@/core/time/intl-zones";
import type { Unsaved } from "../../entries-client";
import { useAlbum, usePerson, type Mine } from "../person";
import { goSignIn, rememberIntent, SIGN_IN_COPY, takeIntent } from "../sign-in";
import styles from "./add.module.css";
import { Composer, type ComposerHandle, type Start } from "./composer";

const COPY = {
  invite: "Sign in to put your own life on the line.",
  signIn: "sign in",
  notNow: "not now",
  saved: "On the line.",
};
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
  const { where, userId, entries, mine } = usePerson();
  const album = useAlbum(mine?.album);
  /** What is open, and whose it is. Someone else signing in closes it, and what was typed is kept for its owner. */
  const [composing, setComposing] = useState<{ start: Start; key: string; userId: string | null; mine: Mine | null } | null>(null);
  const [inviting, setInviting] = useState<EntryTiming | null>(null);
  const [waiting, setWaiting] = useState<Unsaved[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [saidSaved, setSaidSaved] = useState(false);
  const composer = useRef<ComposerHandle>(null);
  const button = useRef<HTMLButtonElement>(null);
  const holder = useRef<HTMLDivElement>(null);

  // Known a moment after the composer opened.
  if (composing && !composing.mine && mine) setComposing({ ...composing, mine, userId });
  if (composing?.userId && userId && composing.userId !== userId) setComposing(null);
  if (inviting && where === "in") setInviting(null);

  const isOpen = composing !== null || inviting !== null;
  useEffect(() => onComposing(isOpen), [isOpen, onComposing]);
  useEffect(() => {
    if (!composing) onTiming(null);
  }, [composing, onTiming]);

  const lookForWaiting = useCallback(() => setWaiting(mine?.entries.unsaved() ?? []), [mine]);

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
    if (where === "out") setInviting(timing);
    else begin({ base: null, timing, chosen }, true);
  }
  function resume(unsaved: Unsaved) {
    // What the line has now may be newer than what the draft was made from. Saving finds that out.
    begin({ base: unsaved.base, timing: unsaved.content.timing, chosen: true, unsaved }, false);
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
    const intent = takeIntent();
    const kept = mine.entries.unsaved();
    const draft = intent?.draft && kept.find((one) => one.draft === intent.draft);
    // Known only once the phone has asked who is signed in.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWaiting(kept);
    if (!intent) return;
    const start: Start | null = draft
      ? { base: draft.base, timing: draft.content.timing, chosen: true, unsaved: draft }
      : intent.draft ? null
      : { base: null, timing: intent.timing ?? { start: now(), end: null }, chosen: false, name: intent.name?.slice(0, MAX_NAME_LENGTH), words: intent.words };
    if (start) setComposing({ start, key: crypto.randomUUID(), userId, mine });
  }, [mine, userId]);

  useEffect(() => {
    if (!saidSaved) return;
    const timer = setTimeout(() => setSaidSaved(false), SAID_MS);
    return () => clearTimeout(timer);
  }, [saidSaved]);

  function closed() {
    setComposing(null);
    lookForWaiting();
    button.current?.focus({ preventScroll: true });
  }

  async function signIn() {
    if (inviting) rememberIntent({ timing: inviting });
    setProblem(await goSignIn(setProblem));
  }

  // One thing at a time in the corner, the most pressing first.
  const stuck = album.sending.find((one) => one.problem);
  const moving = album.sending.length;
  const lost = album.lost.find(({ entryId }) => entries.has(entryId));
  const [draft] = waiting;
  const photos = (count: number) => (count === 1 ? "1 photo" : `${count} photos`);
  const corner: { text: string; opens?: string; resumes?: Unsaved } | null =
    stuck ? { text: "a photo was not added", opens: stuck.entryId }
    : moving ? { text: `adding ${photos(moving)}, stay here`, opens: album.sending[0].entryId }
    : lost ? { text: `${photos(lost.count)} not added to “${short(entries.get(lost.entryId)!.name)}”`, opens: lost.entryId }
    : draft ? { text: `not kept yet: “${short(draft.content.name.trim() || draft.content.words?.trim() || draft.when || "no name")}”`, resumes: draft }
    : saidSaved ? { text: COPY.saved }
    : null;
  function follow() {
    if (corner?.resumes) resume(corner.resumes);
    if (!corner?.opens) return;
    if (corner.opens === lost?.entryId && !moving) mine?.album.forgetLost();
    onOpen(corner.opens);
  }

  return (
    <div ref={holder} tabIndex={-1} className={styles.holder}>
      {(where === "in" || where === "out" || where === "asking") && (
        <div className={`${styles.corner} ${hidden || isOpen ? styles.away : ""}`} inert={hidden || isOpen}>
          <p role="status">
            {corner && (corner.opens || corner.resumes ? <button type="button" onClick={follow}><span>{corner.text}</span></button> : <span>{corner.text}</span>)}
          </p>
          <button ref={button} type="button" className={styles.plus} aria-label="add to the line" onClick={() => add(looking(), false)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5v11M6.5 12h11" /></svg>
          </button>
        </div>
      )}
      {inviting && (
        <section role="dialog" aria-label={COPY.invite} className={styles.invite}>
          <p>{COPY.invite}</p>
          <div>
            <button type="button" onClick={() => setInviting(null)}><span>{COPY.notNow}</span></button>
            <button type="button" className={styles.main} onClick={() => void signIn()}><span>{COPY.signIn}</span></button>
          </div>
          <p role="status" className={styles.inviteSays}>{problem === SIGN_IN_COPY.openingGoogle ? problem : (problem ?? "")}</p>
        </section>
      )}
      {composing && (
        <Composer
          key={composing.key}
          ref={composer}
          start={composing.start}
          mine={composing.mine}
          out={where === "out"}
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

const short = (text: string) => (text.length > 24 ? `${text.slice(0, 22).trimEnd()}…` : text);
