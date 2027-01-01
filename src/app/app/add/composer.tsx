import { Fragment, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { ENTRY_PROBLEMS, isBare as isBareEntry, lineName, MAX_WORDS_LENGTH, parseText, parseWhen, sameContent, sameTiming, type Entry, type EntryContent } from "@/core/entry";
import { formatGiven, formatTiming, fromUnixMs, hasPlace, type EntryTiming, type GivenDate } from "@/core/time";
import { answerIsFor, covering, ownTime, photoTimes, roughCover, whenTaken, type SaidWhen } from "@/core/photo";
import { intlZones } from "@/core/time/intl-zones";
import { given, holds, notice, place, say, takeName, told, type Giving, type Noticed } from "@/core/when";
import type { EntriesClient, SaveAnswer, Unsaved } from "../../entries-client";
import { useErasing } from "../erasing";
import { notePicked } from "../../photos-client";
import { readNow, takeIn, useAlbum, type Mine } from "../person";
import { goSignIn } from "../sign-in";
import { forgetIntent, forgetNote, keepNote, rememberIntent, type Typed } from "../typed-early";
import { SHORT } from "../line/opened";
import styles from "./add.module.css";
import { contextAt, locale, zoneNow } from "./context";
import { Deliberate, DOUBLE_TAP_MS, isRepeat } from "./deliberate";
import { caretIn, isTooLong, settle } from "./few-words";
import { countOf, kindsOf } from "./counts";
import { arrive, asChange, onlyPhotos, part, standHere, wait, ways, type Chosen, type Way } from "./on-its-way";
import { ClosesIcon, KeepsIcon, PhotosIcon, PutsUpIcon, TakesIcon, UndoesIcon } from "./icons";
import { Picked, Strip } from "./photos";
import { createLive } from "./live";
import { InWords, OnDisc } from "./when";
import { UNPLACED } from "./when-words";

const COPY = {
  name: "A few words",
  words: "More",
  // These five are signs on the screen, and only a voice says them.
  putUp: "put it up",
  puttingUp: "putting it up",
  keep: "keep",
  keeping: "keeping",
  close: "close",
  /** The date in the title is offered: a voice asks, and the screen shows only the date. */
  wasIt: (when: string) => `was it ${when}?`,
  undo: (when: string) => `undo ${when}`,
  photos: "photos",
  forLater: "keep it for later",
  throwAway: "throw it away",
  leaving: "Not on the line yet.",
  leavingChange: "Not kept yet.",
  goBack: "go back",
  dropChange: "drop the change",
  // When it was sent and no answer came, or when something new shows on the line by now.
  mayBeThere: "This may be on the line already, and then it stays.",
  isThere: "This is on the line already, and stays there.",
  changeMayBeKept: "This change may be kept already, and then it stays.",
  since: "What you wrote since is not kept yet.",
  photosNotKept: (more: boolean) => `${more ? "New photos" : "Photos"} are not kept for later.`,
  notStored: "This phone cannot store it. It is gone when Kairoscope closes.",
  signIn: "sign in",
  signedOut: "You are signed out. Your words are kept on this phone.",
  signInFirst: "You are signed out. Your words wait while you sign in.",
  signedOutPhotos: "You are signed out.",
  pickAgain: "Pick the photos again after signing in.",
  signedOutNotKept: "You are signed out, and this phone cannot store your words. Copy them first.",
  whoIsHere: "Finding out who is signed in.",
  photosLater: "Photos come after signing in.",
  says: (one: boolean, when: string) => `${one ? "taken" : "one was taken"} ${when}`,
  /** `none` of `all` have no date, and `ahead` of them one in the future. */
  noDate(none: number, ahead: number, all: number) {
    const say = (some: number, one: string, more: string) =>
      some === 0 ? "" : some < all ? (some === 1 ? `One of them ${one}.` : `${some} of them ${more}.`) : all === 1 ? `This photo ${one}.` : `These photos ${more}.`;
    return `${say(none, "has no date", "have no date")} ${say(ahead, "is dated in the future", "are dated in the future")}`.trim();
  },
  /** Some of those picked, or all of them, are on the line. */
  there: (some: number, all: number) =>
    some < all ? `${some === 1 ? "One is" : `${some} are`} on the line already.` : `${all === 1 ? "This photo is" : "These photos are"} on the line already.`,
  undated: (count: number) => `${countOf(count)} without a date`,
  videos: (count: number) => (count === 1 ? "One video left out." : `${count} videos left out.`),
  large: (count: number) => (count === 1 ? "One is too large." : `${count} are too large.`),
  unread: (count: number) => (count === 1 ? "One could not be read." : `${count} could not be read.`),
  noDates: (count: number) => (count === 1 ? "One has no date." : `${count} have no date.`),
  aboutWhen: "About when?",
  whenTaken: "when it was taken",
  photosGone: (count: number) => (count === 1 ? "Pick the photo again." : `Pick the ${count} photos again.`),
  changed: "This was changed somewhere else meanwhile:",
  mine: "keep mine",
  theirs: "keep that one",
  deleted: "This was deleted somewhere else.",
  anew: "put it back as it is here",
  letGo: "let it go",
};

/** What the composer opens with. */
export interface Start {
  /** The entry being changed, or null for a new one. */
  base: Entry | null;
  timing: EntryTiming;
  /** The person pointed at that time, so nothing else is offered in its place. */
  chosen: boolean;
  /** Nobody said when, and the line stood at the present: "just now". */
  now?: boolean;
  /** Typed on an earlier visit and never saved. */
  unsaved?: Unsaved;
  /** This many never arrived, and have to be picked again. */
  gone?: number;
  /** What those are known by. */
  marks?: string[];
}

export interface ComposerHandle {
  /** A finger on the line says when. */
  point(date: GivenDate): void;
  /** Nothing has been typed or picked. */
  isBlank(): boolean;
  close(): void;
}

interface Props {
  ref: Ref<ComposerHandle>;
  start: Start;
  /** It came with a tap that may be the first of two, so no keyboard comes yet. */
  waitsToType: boolean;
  /** How to save it. Null while nobody is known to be signed in. */
  mine: Mine | null;
  /** Names what is typed while the phone cannot tell whose it is. */
  note: string;
  /** Until then, who keeps what is typed: the person this phone most likely belongs to, if it knows one. */
  early: Early | null;
  /** Nobody is, as it turned out. False while that is not known. */
  out: boolean;
  /** Everything of theirs on the line, for "in college". */
  entries: ReadonlyMap<string, Entry>;
  /** `each` is when each of several photos is. */
  onTiming(timing: EntryTiming | null, each?: readonly EntryTiming[]): void;
  /** Several when photos were put there by themselves. */
  onSaved(entries: { id: string; timing: EntryTiming }[]): void;
  onOpenPhoto(entryId: string, photoId: string): void;
  /** With what they typed, when it was closed to go on with later. */
  onClose(later?: Typed): void;
}
/** What of a person's client works without their being signed in. */
export type Early = Pick<EntriesClient, "keep" | "discard" | "lasts">;

/** While a date is being typed, the line waits for a pause before it goes there. */
const PAUSE_MS = 450;
/** More photos than this are a number, and the line shows where they go. Nobody looks through hundreds of small pictures here. */
const MANY = 12;
/** While many are read, what has been found out so far is shown this often. */
const TOLD_MS = 150;
/** Typing is kept on the phone this often at least, and at once when the page is left. */
const KEEP_MS = 300;
/** A date in the title is offered, or no longer, after a pause this long: not with every letter. */
const NOTICE_MS = 500;
/** Past this many letters it is offered smaller, to fit on its row. */
const LONG_DATE = 16;
const SHORT_AGAIN = 120;

/** Adding something, or changing it: what it is, when, and anything else that matters to them. */
export function Composer({ ref, start, waitsToType, mine, note, early, out, entries, onTiming, onSaved, onOpenPhoto, onClose }: Props) {
  /** Both change when something deleted elsewhere is put back: it is then a new entry. */
  const [base, setBase] = useState(start.unsaved ? start.unsaved.base : start.base);
  const [id, setId] = useState(() => start.unsaved?.id ?? base?.id ?? crypto.randomUUID());
  /** The title they gave it. Until there is one, what they said happened stands there (`title`). */
  const [ownTitle, setName] = useState(start.unsaved?.content.name ?? base?.name ?? "");
  const [words, setWords] = useState((start.unsaved ? start.unsaved.content.words : base?.words) ?? "");
  /** What they said about when. */
  const [answer, setAnswer] = useState<Giving>(() => {
    const when = start.unsaved?.when;
    const from = given(start.timing, start.chosen);
    return when ? say(from, when, contextAt(Date.now(), zoneNow(), entries, id)) : from;
  });
  const [files, setFiles] = useState<Chosen[]>(() => [...(ways.get(start.unsaved?.draft ?? "")?.files ?? [])]);
  /** What is picked outlives this screen, as long as the page does. */
  const [staysPicked, setStaysPicked] = useState(() => ways.has(start.unsaved?.draft ?? ""));
  /** Chosen on an earlier visit, and gone with that page. Said until photos are chosen again. */
  const [gone, setGone] = useState(() => (files.length > 0 ? 0 : (start.unsaved?.photos ?? start.gone ?? 0)));
  /** Sent, and no answer came. So it may be on the line, whatever the fields say now. */
  const [sent, setSent] = useState(start.unsaved?.sent ?? []);
  const unsure = sent.length > 0;
  const [asking, setAsking] = useState(false);
  /** What the disc says while it turns. */
  const [live] = useState(createLive);
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<Extract<SaveAnswer, { ok: false }> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** They wanted to add photos while nobody was signed in. */
  const [photosAsked, setPhotosAsked] = useState(false);
  /** Photos that went ahead of a change that is not kept yet. */
  const [sentAhead, setSentAhead] = useState<string[]>([]);
  /** They wanted it kept before it was known who they are. */
  const [tooSoon, setTooSoon] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  /** What is typed would outlive the page. */
  const [lasts, setLasts] = useState(true);

  const nameField = useRef<HTMLTextAreaElement>(null);
  const wordsField = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** When it was opened last: a photo taken from it is younger. */
  const opened = useRef(Infinity);
  const page = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLElement>(null);
  const whenRow = useRef<HTMLDivElement>(null);
  /** Where a finger came down on the room under the words, or null when it was on something. */
  const onRoom = useRef<number | null>(null);
  const unsaved = useRef<Unsaved | undefined>(start.unsaved);
  /** Counts the times it was put up. Closing meanwhile, or doing it again, leaves the earlier one behind. */
  const turn = useRef(0);
  /** It is on its way to the server, and may land whatever happens here. */
  const isSent = useRef(false);
  /** What stands here now, to tell whether it changed while it was on its way. */
  const stands = useRef("");
  const isGone = useRef(false);
  const landedNow = useRef<(answer: SaveAnswer) => void>(() => {});
  const picked = useRef<readonly Chosen[]>(files);
  const album = useAlbum(mine?.album);

  const zone = zoneNow();
  const context = useMemo(() => contextAt(now, zone, entries, id), [now, zone, entries, id]);

  // --- photos, and what they say about when ---

  /** The title follows the words for when with every letter, and is never copied, so nothing of it is left behind. */
  const { title } = told(answer, ownTitle);
  const says = Boolean(title.trim() || words.trim());
  const isMany = files.length > MANY;
  const good = useMemo(() => files.filter((one) => !one.problem), [files]);
  /** Nothing is said, so each photo stands on the line by itself, when it was taken. */
  const isBare = !base && !says && good.length > 0;
  /** By themselves, those that are on the line already do not go there again. */
  const thereCount = isBare ? good.filter(({ there }) => there).length : 0;
  const readable = useMemo(() => (thereCount > 0 && thereCount < good.length ? good.filter(({ there }) => !there) : good), [good, thereCount]);
  const isRead = readable.every((one) => one.looked);
  const ownTimes = useMemo(() => readable.map(({ taken }) => ownTime(taken, clockAt(now))), [readable, now]);
  const first = ownTimes.find((time) => time !== null);
  const undated = isRead ? ownTimes.filter((time) => time === null).length : 0;
  const ahead = readable.filter(({ taken }, i) => taken && !ownTimes[i]).length;
  /** A place on the line was held, and nothing they say after that is only about some of the photos. */
  const [isHeld, setHeld] = useState(start.chosen && !base);
  /** Which photos their answer was about, or null while that cannot be told. */
  const [askedOf, setAskedOf] = useState<SaidWhen["of"] | null>(null);
  const isFor = (held: boolean) => answerIsFor({ own: ownTimes, isOneThing: !isBare, isRead }, held);
  if (answer.chosen && askedOf === null && isFor(isHeld)) setAskedOf(isFor(isHeld));
  const isOf = askedOf ?? "all";
  // The photos it was about have been left out, and it goes with them.
  if (!base && !says && isRead && undated === 0 && askedOf === "undated") {
    setAskedOf(null);
    setAnswer(given(start.timing, false));
  }
  const hasSaid = answer.chosen && !answer.unplaced && hasPlace(answer.timing);
  const said = hasSaid ? { timing: answer.timing, of: isOf } : null;
  const times = photoTimes(ownTimes, said);
  /** What they say is about some of the photos, so it is what stands there, and not what all of them cover. */
  const saysUndated = isBare && isOf === "undated" && undated > 0 && answer.chosen;
  // Once the date of a photo stands there it stays, also when they go on to say what it was.
  const [usesPhoto, setUsesPhoto] = useState(false);
  if (isBare && first && !usesPhoto) setUsesPhoto(true);
  const takes = !base && usesPhoto && !answer.chosen && !answer.unplaced && !(isBare && undated > 0) ? first : undefined;
  const { giving } = told(takes ? place(answer, takes.start as GivenDate) : answer, ownTitle);
  function setGiving(next: Giving, points = false) {
    // Back at the photo's own date, such as after words that were cleared again: nobody has said anything.
    const isUndone = usesPhoto && first && !points && !next.unplaced && !next.words && sameTiming(next.timing, first);
    setAnswer(isUndone ? given(start.timing, false) : next);
    const held = !isUndone && next.chosen && (isHeld || points);
    setHeld(held);
    setAskedOf(isFor(held));
  }
  // Asked once, without being asked for.
  const [hasAsked, setHasAsked] = useState(false);
  if (isBare && undated > 0 && (!isMany || undated === readable.length) && !answer.chosen && !hasAsked) {
    setHasAsked(true);
    setAsking(true);
  }

  // Photos do not outlive the page, and their date is nothing the person said.
  const { timing, chosen } = says || base ? giving : answer;
  const content: EntryContent = { name: title, timing, ...(words.trim() && { words }) };
  const typed = base
    ? !sameContent(content, { name: base.name, timing: base.timing, ...(base.words && { words: base.words }) }) || giving.unplaced
    : Boolean(says || giving.words.trim());
  const changed = typed || good.length > 0 || gone > 0 || unsure;
  /** There is more to it than photos that do not outlive the page. */
  const keeps = typed || gone > 0 || unsure || staysPicked;

  function lookAt(mine: Mine, some: readonly { key: string; file: File }[]) {
    const found = new Map<string, Partial<Chosen>>();
    let telling: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      telling = undefined;
      const now = new Map(found);
      found.clear();
      setFiles((files) => files.map((one) => (now.has(one.key) ? { ...one, ...now.get(one.key) } : one)));
    };
    const find = (key: string, what: Partial<Chosen>) => {
      found.set(key, { ...found.get(key), ...what });
      telling ??= setTimeout(tell, some.length > MANY ? TOLD_MS : 0);
    };
    // The dates first, for which the head of each file is enough. Nothing is opened for them.
    const heads = some.map(({ key, file }) => mine.photos.glance(file).then(async (answer) => {
      const mark = answer.ok ? (await mine.photos.markOf(file)) ?? undefined : undefined;
      find(key, answer.ok ? { looked: true, taken: answer.taken, mark } : { problem: answer.message, error: answer.error });
      // A few are shown here, so they are opened, and it turns out whether they can be.
      if (answer.ok && some.length <= MANY) void mine.photos.look(file).then((look) => look.ok || find(key, { problem: look.message, error: look.error }));
    }));
    void Promise.all(heads).then(async () => {
      const there = await mine.album.alreadyThere(some.map(({ file }) => file));
      for (const { key, file } of some) if (there.has(file)) find(key, { there: true });
    });
  }

  // --- a date in the title is offered, and never used by itself ---

  const [noticed, setNoticed] = useState<Noticed | null>(null);
  /** What a tap on it made of the two, and what they were. It can be undone until either is something else. */
  const [took, setTook] = useState<{ title: string; answer: Giving; before: { title: string; answer: Giving; at: number } } | null>(null);
  /** Whatever says when already wins: they do, or a photo that has a date. */
  const mayNotice = !base && !answer.chosen && !answer.words && !first && isRead && !asking && ownTitle.trim() !== "";
  const noticeNow = () => (mayNotice ? notice(answer, ownTitle, contextAt(Date.now(), zoneNow(), entries, id), start.unsaved !== undefined) : null);
  const latestNotice = useRef(noticeNow);
  useEffect(() => {
    latestNotice.current = noticeNow;
  });
  useEffect(() => {
    const timer = setTimeout(() => setNoticed(latestNotice.current()), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [ownTitle, mayNotice]);
  const wordsOfNoticed = ({ timing }: Noticed) => formatTiming(timing, locale, intlZones);
  const isTaken = took !== null && took.answer === answer && took.title === ownTitle && !asking;
  const notes = isTaken ? "undo" : mayNotice && noticed && holds(ownTitle, noticed) ? "offer" : null;
  function takeNoticed() {
    // What they wrote since it was shown may say something else.
    const now = noticeNow();
    if (!now || !noticed || wordsOfNoticed(now) !== wordsOfNoticed(noticed)) return setNoticed(now);
    setMessage(null);
    const at = nameField.current?.selectionStart ?? 0;
    setTook({ title: now.title, answer: now.giving, before: { title: ownTitle, answer, at } });
    become(now.title, now.giving, caretIn(now.title, ownTitle, at));
  }
  /** The field would put the caret at the end. */
  function become(title: string, answer: Giving, at: number) {
    flushSync(() => {
      setName(title);
      setGiving(answer);
    });
    if (document.activeElement === nameField.current) nameField.current?.setSelectionRange(at, at);
  }
  function undoNoticed() {
    if (!took) return;
    setTook(null);
    become(took.before.title, took.before.answer, took.before.at);
  }

  // --- what is typed is on the phone before anything can go wrong ---

  const latest = useRef<() => void>(() => {});
  /** Saved or thrown away, so there is nothing left to keep. */
  const done = useRef(false);
  /** Photos by themselves are being put up. At once, because a second tap can come before the screen is drawn again. */
  const isPutting = useRef(false);
  const mineNow = useRef<Mine | null>(null);
  /** It is kept as a note, since the phone cannot tell whose it is. */
  const isNote = useRef(false);
  // Once it was certain that nobody is signed in, whoever is typing may be anyone.
  const [isAnyone, setIsAnyone] = useState(false);
  if (out && !isAnyone) setIsAnyone(true);
  const owner = mine?.entries ?? (isAnyone ? null : early);
  const when = giving.unplaced ? giving.words : undefined;
  const photos = good.length || gone || undefined;
  const marks = good.length > 0 ? good.flatMap(({ mark }) => mark ?? []) : gone > 0 ? start.unsaved?.marks ?? start.marks : undefined;
  const asTyped = (): Typed => ({ timing, chosen, name: title, words, when, photos });
  useEffect(() => {
    // Photos chosen before it was known whose they are.
    if (mine && mineNow.current !== mine) lookAt(mine, files.filter((one) => !one.looked && !one.problem));
    mineNow.current = mine;
    picked.current = files;
    stands.current = JSON.stringify([content, when, files.map(({ key }) => key)]);
    latest.current = () => {
      if (saving || done.current) return;
      if (!owner) {
        const stored = !changed || keepNote(note, asTyped());
        setLasts(stored);
        if (!changed && isNote.current) forgetNote(note);
        isNote.current = changed;
        // It was filed under the person who was here last. That was only likely.
        if (unsaved.current && stored) {
          early?.discard(unsaved.current);
          unsaved.current = undefined;
        }
        return;
      }
      if (changed) {
        unsaved.current = owner.keep({
          id, content, base: unsaved.current ? unsaved.current.base : base, when, photos, marks, chosen,
        }, unsaved.current);
        setLasts(owner.lasts(unsaved.current));
      } else if (unsaved.current) {
        owner.discard(unsaved.current);
        unsaved.current = undefined;
      }
      // Kept under their name, so it is no longer anyone's.
      if (isNote.current) forgetNote(note);
      isNote.current = false;
    };
  });
  useEffect(() => {
    const timer = setTimeout(() => latest.current(), KEEP_MS);
    return () => clearTimeout(timer);
  }, [ownTitle, words, answer, usesPhoto, good.length, marks?.length, gone, mine, out]);
  useEffect(() => {
    const keep = () => latest.current();
    isGone.current = false;
    // Opened again while it is on its way.
    const leave = unsaved.current && standHere(unsaved.current.draft, (answer) => landedNow.current(answer));
    document.addEventListener("visibilitychange", keep);
    window.addEventListener("pagehide", keep);
    return () => {
      isGone.current = true;
      document.removeEventListener("visibilitychange", keep);
      window.removeEventListener("pagehide", keep);
      leave?.(picked.current);
      const way = unsaved.current && ways.get(unsaved.current.draft);
      if (way) way.files = picked.current;
      // Someone else signed in and closed this. The last letters are kept too.
      if (!done.current) keep();
    };
  }, []);

  // Nothing of an entry is cleaned up while it is being written on.
  const writtenOn = base && id;
  const writtenIn = mine?.album;
  useEffect(() => (writtenOn ? writtenIn?.write(writtenOn) : undefined), [writtenOn, writtenIn]);

  // --- the line follows ---

  const standing = JSON.stringify((saysUndated && (!isMany || asking) ? times.filter((_, i) => !ownTimes[i]) : times).filter((time) => time !== null));
  /** For photos by themselves: when each of them is, and what they cover together. */
  const { each, covered } = coverAll(standing, now);
  const shown = giving.unplaced ? null : isBare ? covered : giving.timing;
  const shownKey = JSON.stringify([shown, isBare && shown && each.length > 1 ? each : []]);
  useEffect(() => {
    const isTyping = document.activeElement instanceof HTMLInputElement;
    const timer = setTimeout(() => onTiming(...(JSON.parse(shownKey) as [EntryTiming | null, EntryTiming[]])), isTyping ? PAUSE_MS : 0);
    return () => clearTimeout(timer);
  }, [shownKey, onTiming]);

  /** The server may be slow, and nobody has to wait for it. What was sent may land, and what is here stays theirs. */
  function stopWaiting() {
    if (isSent.current && mine && unsaved.current) {
      const { draft } = unsaved.current;
      const kept = mine.entries.unsaved().find((one) => one.draft === draft) ?? unsaved.current;
      // As a try of its own, so that the answer to that one cannot take newer words along.
      const anew: Unsaved = { ...kept, attempt: crypto.randomUUID() };
      ways.get(draft)!.isApart = true;
      unsaved.current = mine.entries.keep(anew, anew);
      setSent(kept.sent);
    } else turn.current++;
    isPutting.current = false;
    setSaving(false);
  }

  /** It landed after all, while this was open again or being written on. From here on this is a change of what is on the line. */
  function landed(answer: SaveAnswer) {
    const draft = unsaved.current?.draft;
    const way = draft && ways.get(draft);
    const owner = mineNow.current;
    if (!way || !owner || !unsaved.current) return;
    if (!answer.ok) {
      const still: Unsaved = { ...unsaved.current, sent: answer.unsaved.sent };
      unsaved.current = owner.entries.keep(still, still);
      return setSent(still.sent);
    }
    ways.delete(draft);
    setStaysPicked(false);
    const { entry } = answer;
    const { put, left } = part(files, way.sent);
    if (put.length > 0) owner.album.add(entry.id, put);
    setBase(entry);
    setSent([]);
    setFiles(left);
    setFailure(null);
    const isDated = !giving.unplaced && sameTiming(timing, way.content.timing);
    if (isDated) {
      setAnswer(given(entry.timing, true));
      setName(title);
    }
    if (left.length === 0 && isDated && sameContent(content, way.content)) {
      setName(entry.name);
      setWords(entry.words ?? "");
      setLeaving(false);
      owner.entries.discard(unsaved.current);
      unsaved.current = undefined;
    } else {
      const change = asChange({ ...unsaved.current, content, when }, entry, left.length);
      unsaved.current = owner.entries.keep(change, change);
    }
    takeIn(owner, { entry });
  }
  useEffect(() => {
    landedNow.current = landed;
  });

  function close() {
    // It is on its way to the line, and this closes with it.
    if (done.current) return;
    if (saving) stopWaiting();
    // Also when nothing is left of it: a try to keep that is still filed.
    latest.current();
    if (changed) {
      setMessage(null);
      (document.activeElement as HTMLElement | null)?.blur?.();
      setLeaving(true);
    } else onClose();
  }
  const closeNow = useRef(close);
  useEffect(() => {
    closeNow.current = close;
  });

  useImperativeHandle(ref, () => ({
    point(date) {
      if (saving) return;
      setMessage(null);
      setGiving(place(giving, date), true);
    },
    isBlank: () => title === "" && words === "" && files.length === 0,
    close,
  }));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !event.defaultPrevented && closeNow.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Lower on the way back, so that a letter more or less does not move everything to and fro.
  const [isLong, setLong] = useState(false);
  /** From the first time on the words move with the line, both ways. */
  const [hasMoved, setMoved] = useState(false);
  if (isLong ? words.length < SHORT_AGAIN : words.length > SHORT) {
    setLong(!isLong);
    setMoved(true);
  }

  // Fields grow with what is in them, and fit anew when a keyboard comes or the phone is turned.
  useLayoutEffect(() => {
    function grow() {
      const at = page.current?.scrollTop ?? 0;
      for (const field of page.current?.querySelectorAll("textarea") ?? []) {
        field.style.height = "0";
        field.style.height = `${field.scrollHeight}px`;
      }
      // While they were small there was less to scroll.
      if (page.current && page.current.scrollTop !== at) page.current.scrollTop = at;
      // With what comes under it: "More" under the title, and the title under a sentence that says when.
      const active = document.activeElement;
      if (active !== wordsField.current && active?.matches("textarea, input") && page.current?.contains(active)) active.scrollIntoView({ block: "nearest" });
    }
    grow();
    const watch = new ResizeObserver(grow);
    // Not the page: that is as tall as the fields.
    if (page.current) watch.observe(page.current.parentElement!);
    return () => watch.disconnect();
  }, [title, words, isLong]);
  // While the title is written, and it and what stands over it both fit, neither lies over the other. "More" can wait.
  useLayoutEffect(() => {
    if (notes && page.current && nameField.current && document.activeElement === nameField.current && nameField.current.offsetTop + nameField.current.offsetHeight <= page.current.offsetTop + page.current.clientHeight) page.current.scrollTop = 0;
  }, [notes, title]);

  // --- writing: one hand goes from the few words to more, and back ---

  /** What outgrows the few words goes on below in one piece, and the caret stays at its letter. */
  function write(field: HTMLTextAreaElement, isComposing = false) {
    setAsking(false);
    // It asked for what they are now writing.
    setFailure((failure) => (failure && /^name/.test(failure.error) ? null : failure));
    const text = field.value;
    const at = field.selectionStart;
    // It came from what they said about when, or would come back once theirs is gone.
    if (giving.name) setAnswer(takeName(giving));
    // A word that is still being put together cannot change places.
    const next = isComposing ? { name: text, words, moved: false } : settle(text, words);
    if (!next.moved) return setName(next.name);
    flushSync(() => {
      setName(next.name);
      setWords(next.words);
    });
    wordsField.current?.focus();
    if (!next.name) wordsField.current?.setSelectionRange(at, at);
  }
  /** On the way from the date to the disc a Tab goes through the words. Only a tap on them, or writing there, is the end of saying when. */
  const isTabbing = useRef(false);
  function openWhen(open: boolean) {
    // The keyboard stands where the answers come.
    if (open) (document.activeElement as HTMLElement | null)?.blur?.();
    if (open) page.current?.scrollTo({ top: 0 });
    setAsking(open);
  }

  function saidWhen(next: Giving) {
    setMessage(null);
    setFailure(null);
    setGiving(next);
  }

  // --- photos ---

  function choosePhotos() {
    // They could not go along to signing in.
    if (!mine && out) return setPhotosAsked(true);
    // The phone may drop this page while its photo library is open.
    latest.current();
    opened.current = Date.now();
    picker.current?.click();
  }
  function pick(chosen: FileList | null) {
    if (!chosen || chosen.length === 0) return;
    setGone(0);
    // One can have been taken since this opened.
    setNow(Date.now());
    notePicked([...chosen], opened.current);
    const added = [...chosen].map((file) => ({ key: crypto.randomUUID(), file }));
    setFiles((files) => [...files, ...added]);
    if (mine) lookAt(mine, added);
  }
  // For something that is being named, the date a photo carries is only offered.
  const existing = (base && album.photos.get(id)) || [];
  const sending = album.sending.filter((one) => one.entryId === id);
  const isErasing = useErasing();
  const taken = isBare || takes ? null : whenTaken(readable.map((one, i) => (ownTimes[i] ? one : { ...one, taken: undefined })), { kept: existing.filter((one) => !isErasing(one.id).busy), base: base?.timing ?? null, timing: giving.timing, chosen: giving.chosen, unplaced: giving.unplaced });
  const offered = taken === "undated" ? null : taken;
  const isOnlyPhoto = files.length + (first ? 0 : existing.length) === 1;

  // --- saving ---

  /** Each photo goes to the line by itself. The album makes their entries, so nothing here waits for the network. */
  async function saveBare(mine: Mine) {
    const my = ++turn.current;
    isPutting.current = true;
    setSaving(true);
    const isGoing = await putUp(mine, my);
    // Until this closes, when they are on their way. Another tap may have begun meanwhile.
    if (isGoing || turn.current !== my) return;
    isPutting.current = false;
    setSaving(false);
  }
  /** True once they are on their way. Otherwise the screen says what is missing. */
  async function putUp(mine: Mine, my: number): Promise<boolean> {
    const heads = await Promise.all(good.map(({ file }) => mine.photos.glance(file)));
    // Of many it turns out later, when their turn comes.
    const opened = isMany ? [] : await Promise.all(good.map(({ file }) => mine.photos.look(file)));
    const there = await mine.album.alreadyThere(good.map(({ file }) => file));
    if (turn.current !== my) return false;
    // Why one could not be read stands in its place by now. The rest wait for another tap.
    if (!isMany && [...heads, ...opened].some((one) => !one.ok)) return false;
    const clock = clockNow();
    const fresh = good.flatMap(({ file }, i) => {
      const head = heads[i];
      return head.ok && !there.has(file) ? [{ file, own: ownTime(head.taken, clock) }] : [];
    });
    if (fresh.length === 0 && there.size > 0) {
      // What waited for a date has come to the line some other way, and nothing is left of it.
      if (unsaved.current && onlyPhotos(unsaved.current) > 0) throwAway();
      else setMessage(COPY.there(there.size, there.size));
    }
    // What none of them could be taken for stands there by now.
    if (fresh.length === 0) return false;
    const saved = photoTimes(fresh.map(({ own }) => own), said);
    const ready = saved.flatMap((timing, i) => (timing ? [{ file: fresh[i].file, timing }] : []));
    if (ready.length === 0) {
      setAsking(true);
      setMessage(COPY.aboutWhen);
      return false;
    }
    const checked = said && parseWhen(said.timing, clock);
    if (checked && !checked.ok) {
      setMessage(ENTRY_PROBLEMS[checked.problem]);
      return false;
    }
    // The same person may have been signed out and in again meanwhile.
    const owner = mineNow.current ?? mine;
    done.current = true;
    const draft = unsaved.current;
    unsaved.current = undefined;
    if (draft) ways.delete(draft.draft);
    // The album has written down how many there are by the time this returns. Only then does the draft go, which said it until now.
    const going = owner.album.addBare(ready);
    // What was sent with words before may have landed, and then it shows now.
    if (unsure) readNow();
    // Put up before their heads were read, so nothing here has said it.
    owner.album.tell(heads.flatMap((head) => (head.ok ? [] : [head.error])));
    // The ones without a date hold up nobody. The corner says that they are there.
    const undated = new Set(saved.flatMap((timing, i) => (timing ? [] : [fresh[i].file])));
    await wait(owner.entries, files.filter(({ file }) => undated.has(file)), ready.map(({ file }) => file as File), given(start.timing, false).timing, owner.photos.sameFile);
    if (draft) owner.entries.discard(draft);
    forgetNote(note);
    onSaved(await going);
    return true;
  }

  async function save(using: { content: EntryContent; base: Entry | null; id?: string } = { content, base: unsaved.current ? unsaved.current.base : base }) {
    if (saving || isPutting.current || done.current) return;
    setLeaving(false);
    setFailure(null);
    if (!mine) return setTooSoon(true);
    if (giving.unplaced && giving.unread) {
      setAsking(true);
      return setMessage(UNPLACED[giving.unread]);
    }
    if (isBare && !using.id) return saveBare(mine);
    const my = ++turn.current;
    isSent.current = false;
    let going = readable.map(({ file }) => file);
    const isEmpty = using.base !== null && !using.content.name.trim() && !using.content.words;
    if (isEmpty && existing.length === 0) {
      if (going.length === 0 && sending.length === 0) return setFailure({ ok: false, error: "name_missing", message: ENTRY_PROBLEMS.name_missing, unsaved: unsaved.current! });
    }
    if (isEmpty && existing.length === 0 && !isBareEntry(using.base!)) {
      // The server lets the last words go only once it knows of a photo.
      setSaving(true);
      for (const { key, problem } of sending) if (problem) mine.album.retry(key);
      if (going.length > 0) setSentAhead([...sentAhead, ...mine.album.add(id, going)]);
      setFiles((files) => files.filter((one) => one.problem));
      going = [];
      await mine.album.hasOne(id);
      if (turn.current !== my) return;
      setSaving(false);
    }
    // Something that has left the line meanwhile is asked about, like a change of its words.
    if (base && !typed && !unsure && entries.has(id)) {
      if (going.length > 0) mine.album.add(id, going);
      if (unsaved.current) mine.entries.discard(unsaved.current);
      unsaved.current = undefined;
      done.current = true;
      return onSaved([base]);
    }
    setMessage(null);
    setSaving(true);
    const stood = stands.current;
    const before = using.id ? undefined : unsaved.current;
    const old = unsaved.current;
    const draft = mine.entries.keep({ id: using.id ?? id, content: using.content, base: using.base, when: undefined, photos: files.length || gone || undefined, chosen }, before);
    unsaved.current = draft;
    if (isNote.current) forgetNote(note);
    isNote.current = false;
    if (using.id) {
      // Under its new ID it is kept, so the old one can go. Whatever comes next is about the new one.
      if (old) mine.entries.discard(old);
      if (old) ways.delete(old.draft);
      setId(using.id);
      setBase(null);
    }
    const way: Way = { content: using.content, sent: new Set(going), files, isApart: false, here: null };
    ways.set(draft.draft, way);
    setStaysPicked(true);
    isSent.current = true;
    const answer = await mine.entries.retry(draft);
    // The same person may have been signed out and in again meanwhile.
    const owner = mineNow.current ?? mine;
    if (ways.get(draft.draft) !== way) {
      // It was thrown away meanwhile, or put up again, and then that one brings the photos.
      if (answer.ok) takeIn(owner, { entry: answer.entry });
      return;
    }
    if (isGone.current) {
      if (way.here) return way.here(answer);
      arrive(owner, draft.draft, answer);
      if (answer.ok) takeIn(owner, { entry: answer.entry });
      return;
    }
    isSent.current = false;
    setSaving(false);
    // They went on writing.
    if (answer.ok && stands.current !== stood) return landedNow.current(answer);
    if (answer.ok) {
      ways.delete(draft.draft);
      // Closing may have made it a try of its own.
      if (unsaved.current) owner.entries.discard(unsaved.current);
      unsaved.current = undefined;
      done.current = true;
      if (going.length > 0) owner.album.add(answer.entry.id, going);
      takeIn(owner, { entry: answer.entry });
      return onSaved([answer.entry]);
    }
    unsaved.current = answer.unsaved;
    setSent(answer.unsaved.sent);
    setLasts(mine.entries.lasts(answer.unsaved));
    setFailure(answer);
    if (/^date|^ends/.test(answer.error)) setAsking(true);
    // So it leaves the line now, whatever they do with what they wrote.
    if (answer.error === "deleted") takeIn(owner, { deleted: { id: answer.unsaved.id, deletedAt: "" } });
  }
  useEffect(() => {
    // After the fields are free again.
    if (failure && /^name/.test(failure.error)) nameField.current?.focus();
  }, [failure]);

  async function signIn() {
    latest.current();
    rememberIntent(owner && unsaved.current ? { timing, draft: unsaved.current.draft } : { timing, now: start.now && !chosen, chosen, note: isNote.current ? note : undefined });
    const problem = await goSignIn(setMessage);
    if (!problem) return;
    // Whoever signs in later may be someone else.
    forgetIntent();
    setMessage(problem);
  }
  function throwAway() {
    done.current = true;
    for (const key of sentAhead) mine?.album.drop(key);
    if (unsaved.current) ways.delete(unsaved.current.draft);
    if (unsaved.current) (owner ?? early)?.discard(unsaved.current);
    unsaved.current = undefined;
    forgetNote(note);
    // What landed shows up now, and not at some later time.
    if (unsure) readNow();
    onClose();
  }
  function forLater() {
    latest.current();
    onClose(asTyped());
  }

  const isOut = (!mine && out) || failure?.error === "signed_out" || failure?.error === "another_person";
  const theirs = failure?.error === "changed_elsewhere" ? failure.entry : undefined;
  const question = leaving ? "leaving" : theirs ? "theirs" : failure?.error === "deleted" ? "deleted" : null;
  const asked = useRef(question);
  useEffect(() => {
    if (asked.current === question) return;
    asked.current = question;
    // The button that was pressed is gone. A keyboard or a voice goes on from the question, and not from an answer.
    if (document.activeElement === document.body) foot.current?.focus({ preventScroll: true });
  }, [question]);
  useEffect(() => {
    // What was tapped is a field now, or the other way round. A keyboard or a voice goes on from there.
    // The keyboard of the few words goes too, since the disc comes in its place.
    if (asking && (document.activeElement === document.body || document.activeElement instanceof HTMLTextAreaElement)) whenRow.current?.focus({ preventScroll: true });
  }, [asking, giving.side]);
  const there = base ? undefined : entries.get(id);
  const isThere = there !== undefined;
  const asSent = parseText(title, words);
  const isNewer = typed && (giving.unplaced || !asSent.ok || !(there ? [there] : sent).some((one) =>
    sameContent({ name: one.name, timing: one.timing, ...(one.words && { words: one.words }) }, { ...asSent.value, timing })));
  const sentWords = isThere ? COPY.isThere : !unsure ? null : base ? COPY.changeMayBeKept : COPY.mayBeThere;
  const leavingWords = !keeps || (staysPicked && !typed && !unsure) ? COPY.leaving : [
    sentWords ?? (base ? COPY.leavingChange : COPY.leaving), sentWords && isNewer && COPY.since,
    !lasts ? COPY.notStored : files.length > 0 && !staysPicked && COPY.photosNotKept(base !== null),
  ].filter(Boolean).join(" ");
  const signedOutWords = typed && !lasts ? COPY.signedOutNotKept
    : files.length > 0 ? `${typed ? COPY.signInFirst : COPY.signedOutPhotos} ${COPY.pickAgain}`
    : owner ? COPY.signedOut : COPY.signInFirst;
  // "There is nothing here yet" goes the moment there is something.
  const isAnswered = failure?.error === "name_missing" && (says || readable.length > 0 || sending.length > 0);
  const tells = message ?? (leaving ? leavingWords : isOut ? `${signedOutWords}${photosAsked ? ` ${COPY.photosLater}` : ""}` : !mine && tooSoon ? COPY.whoIsHere
    : files.length > 0 && !mine ? COPY.whoIsHere
    : theirs ? COPY.changed : failure?.error === "deleted" ? COPY.deleted : isAnswered ? null : (failure?.message ?? (isTooLong(title) ? ENTRY_PROBLEMS.name_too_long : null)));

  /** The next thing is to say something or to pick a photo, and not yet to put it up. */
  const hasNothing = !base && !says && files.length === 0;
  /** There is something to put up, so the sign for it stands under it. A date alone is nothing yet. */
  const canPutUp = !question && (isOut || base !== null || says || good.length > 0 || unsure || giving.happened !== undefined);
  /** Until there is a place for it, a tap only asks when. */
  const wouldAsk = giving.unplaced || (isBare && isRead && times.every((time) => time === null));
  /** A tap under the words is for more of them. One on the title that closes the ways to say when is over by the time everything has moved up, and is no tap on that room. */
  const room = {
    onPointerDown: (event: React.PointerEvent) => void (onRoom.current = event.target === event.currentTarget ? event.clientY : null),
    onClick: (event: React.MouseEvent) => void (event.target === event.currentTarget && onRoom.current !== null && !asking && !question && !saving && wordsField.current?.focus()),
  };

  const whenSays = !isBare || giving.unplaced ? whenWords(giving, start.now)
    : !isRead && !said ? COPY.whenTaken
    : (asking && times.includes(null)) || !covered ? "when?"
    : (isMany && coverWords(covered, clockAt(now))) || formatTiming(covered, locale, intlZones);
  /** What there is to say about many, one short sentence each. */
  const { videos, large, unread } = kindsOf(files.flatMap(({ error }) => error ?? []));
  /** What is asked, and answered, is only about those without a date. */
  const isAboutUndated = asking && isBare && undated > 0 && undated < readable.length && (!said || isOf === "undated");

  /** How many photos say nothing about when, where a person is told so. */
  const lacksDate = isMany ? null : isBare && undated > 0 && (!said || (isOf === "undated" && undated < readable.length)) ? undated : taken === "undated" ? readable.length : null;

  /** Photos and the sign that puts it up stand together, right under what is being written. */
  const signs = (
    <div className={styles.put} data-ready={canPutUp || undefined}>
      <button type="button" aria-label={COPY.photos} className={hasNothing ? styles.main : styles.photos} aria-disabled={saving || (!mine && out)}
        // The keyboard stays while the finger is down, or the sign would move away from under it.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => !saving && choosePhotos()}
      >
        <PhotosIcon />
      </button>
      {canPutUp && (
        isOut ? (
          <button type="button" className={styles.main} onClick={() => void signIn()}><span>{COPY.signIn}</span></button>
        ) : (
          <button type="button" aria-label={base ? (saving ? COPY.keeping : COPY.keep) : saving ? COPY.puttingUp : COPY.putUp} aria-disabled={saving} data-asks={wouldAsk || undefined}
            // The keyboard stays while the finger is down, or the sign would move away from under it.
            onMouseDown={(event) => event.preventDefault()}
            onClick={({ nativeEvent, currentTarget }) => {
              // Safari gives a tap beside a button to the button. Between it and the words it was meant for the words.
              const isAbove = nativeEvent.detail > 0 && onRoom.current !== null && onRoom.current < currentTarget.getBoundingClientRect().top;
              if (isAbove && !asking) return wordsField.current?.focus();
              // It can come to stand where a double-tap on the words began.
              if (!isRepeat(nativeEvent, DOUBLE_TAP_MS)) void save();
            }}
          >
            {base ? <KeepsIcon /> : <PutsUpIcon />}
          </button>
        )
      )}
    </div>
  );
  const closes = <button type="button" aria-label={COPY.close} onClick={close}><ClosesIcon /></button>;

  return (
    <section role="dialog" aria-label={base ? "Change this" : "Add to the line"} data-moves={hasMoved || undefined} data-asking={(asking && !question) || undefined} className={styles.composer}
      onKeyDown={({ key }) => void (isTabbing.current = key === "Tab")}
      onKeyUp={() => void (isTabbing.current = false)}
    >
      <div className={styles.room} />
      <div ref={page} className={styles.page} data-asking={asking || undefined} inert={saving} onFocus={() => setLeaving(false)} {...room}>
        <div ref={whenRow} tabIndex={-1} className={styles.whenRow} data-notes={notes ?? undefined}>
          {asking && !question && closes}
          {asking ? (
            <InWords giving={giving} text={whenSays} said={message !== null} isNoted={lacksDate !== null} context={context} live={live} onChange={saidWhen} />
          ) : (
            <button
              type="button"
              className={styles.whenLine}
              aria-expanded={false}
              aria-label={`when: ${whenSays}`}
              onClick={() => {
                setNow(Date.now());
                setMessage(null);
                openWhen(true);
              }}
            >
              <span className={giving.unplaced ? styles.waiting : ""}>{whenSays}</span>
            </button>
          )}
          {/* Always there, like the one below. One button for both, so that a voice stays on it. */}
          <div role="status" className={styles.notes}>
            {notes && (
              <button
                type="button"
                data-long={(!isTaken && wordsOfNoticed(noticed!).length > LONG_DATE) || undefined}
                aria-label={isTaken ? COPY.undo(whenSays) : COPY.wasIt(wordsOfNoticed(noticed!))}
                // The keyboard stays, and so does the caret.
                onMouseDown={(event) => event.preventDefault()}
                // The second tap of a double-tap would undo the first.
                onClick={({ nativeEvent }) => !isRepeat(nativeEvent, DOUBLE_TAP_MS) && (isTaken ? undoNoticed() : takeNoticed())}
              >
                {isTaken ? <UndoesIcon /> : <><TakesIcon /><span>{wordsOfNoticed(noticed!)}</span></>}
              </button>
            )}
          </div>
        </div>
        {/* Always there, so that a voice says what comes into it. */}
        <div role="status" className={`${styles.offer} ${asking ? styles.small : ""}`}>
          {offered && (
            <button type="button" className={styles.putThere} onClick={() => setGiving(place(giving, offered))}>
              <span>{COPY.says(isOnlyPhoto, formatTiming({ start: offered, end: null }, locale, intlZones))}</span>
            </button>
          )}
          {isBare && !isMany && thereCount > 0 && !message && <p>{COPY.there(thereCount, good.length)}</p>}
          {lacksDate !== null && <p>{COPY.noDate(lacksDate - ahead, ahead, readable.length)}</p>}
        </div>
        <textarea
          ref={nameField}
          data-name
          // A phone opens its keyboard only for a field that got the caret within the touch, and with this it waits: the keyboard comes when it goes.
          inputMode={waitsToType ? "none" : undefined}
          data-said={title !== "" || undefined}
          className={styles.name}
          rows={1}
          value={title}
          enterKeyHint="next"
          aria-label={COPY.name}
          placeholder={COPY.name}
          onFocus={() => !isTabbing.current && setAsking(false)}
          onChange={(event) => write(event.target, (event.nativeEvent as InputEvent).isComposing)}
          onCompositionEnd={(event) => write(event.currentTarget)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            wordsField.current?.focus();
          }}
        />
        <textarea
          ref={wordsField}
          className={styles.words}
          data-long={isLong || undefined}
          rows={1}
          value={words}
          maxLength={MAX_WORDS_LENGTH}
          aria-label={COPY.words}
          placeholder={COPY.words}
          onFocus={() => !isTabbing.current && setAsking(false)}
          onChange={(event) => {
            setAsking(false);
            setWords(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Backspace" || words || event.nativeEvent.isComposing) return;
            event.preventDefault();
            nameField.current?.focus();
          }}
        />
        {mine && <Strip photos={existing} sending={sending} progress={album.progress} album={mine.album} client={mine.photos} onOpen={(photo) => onOpenPhoto(id, photo)} />}
        {isMany && (
          <div className={`${styles.many} ${isBare ? styles.alone : ""}`}>
            {/* How many will go up. */}
            {good.length > 0 && <p>{isAboutUndated ? COPY.undated(undated) : countOf(isBare ? readable.length : good.length)}</p>}
            <p>
              {thereCount > 0 && !message && <span>{COPY.there(thereCount, good.length)} </span>}
              {videos > 0 && <span>{COPY.videos(videos)} </span>}
              {large > 0 && <span>{COPY.large(large)} </span>}
              {unread > 0 && <span>{COPY.unread(unread)}</span>}
            </p>
            {isBare && undated > 0 && !said && !asking && (
              <button type="button" onClick={() => openWhen(true)}><span>{COPY.noDates(undated)}</span></button>
            )}
          </div>
        )}
        {files.length > 0 && !isMany && (
          <ul className={`${styles.files} ${isBare ? styles.alone : ""} ${isBare && asking ? styles.asked : ""}`}>
            {files.map(({ key, file, problem }, i) => (
              // Asked when those without a date were, a person sees those.
              <li key={key} hidden={isBare && asking && undated > 0 && ownTimes[readable.findIndex((one) => one.key === key)] != null}>
                {problem ? <p>{problem}</p> : <Picked file={file} photos={mine?.photos} alt={`photo ${i + 1} to add`} />}
                <Deliberate aria-label={`leave out photo ${i + 1}`} onClick={() => setFiles(files.filter((one) => one.key !== key))}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
                </Deliberate>
              </li>
            ))}
          </ul>
        )}
        {gone > 0 && <p className={styles.note}>{COPY.photosGone(gone)}</p>}
        {/* Naming HEIC asks the phone for the photo as it is, not as a converted copy. */}
        <input
          ref={picker}
          type="file"
          accept="image/*,image/heic,image/heif"
          multiple
          hidden
          onChange={(event) => {
            pick(event.target.files);
            event.target.value = "";
          }}
        />
      </div>

      <footer ref={foot} tabIndex={-1} className={styles.foot} data-question={question ?? undefined} {...room}>
        <div role="status" className={styles.says}>
          {tells && <p>{tells}</p>}
          {theirs && !message && (
            <p className={styles.theirs}><b>{lineName(theirs)}</b> {formatTiming(theirs.timing, locale, intlZones)}{theirs.words && <> · {theirs.words}</>}</p>
          )}
        </div>
        {!question && (asking ? (
          <OnDisc
            giving={giving}
            context={context}
            live={live}
            canBeNow={start.now === true && !base}
            onSetAside={(said) => setWords((words) => (words.trim() ? `${words.trimEnd()}\n${said}` : said))}
            onChange={saidWhen}
          >
            {signs}
          </OnDisc>
        ) : signs)}
        <div className={`${styles.actions} ${question ? styles.asks : ""}`}>
          {leaving ? (
            // What loses nothing stands where "close" was, under the finger. It waits too: photos do not come back.
            <Fragment key="leaving">
              <Deliberate className={styles.main} onClick={() => (keeps ? forLater() : setLeaving(false))}>
                <span>{keeps ? COPY.forLater : COPY.goBack}</span>
              </Deliberate>
              <Deliberate onClick={throwAway}><span>{keeps && (isThere || (unsure && base)) ? COPY.letGo : base && keeps ? COPY.dropChange : COPY.throwAway}</span></Deliberate>
            </Fragment>
          ) : theirs ? (
            <Fragment key="theirs">
              <Deliberate onClick={() => { takeIn(mine!, { entry: theirs }); throwAway(); }}><span>{COPY.theirs}</span></Deliberate>
              <Deliberate className={styles.main} onClick={() => void save({ content, base: theirs })}><span>{COPY.mine}</span></Deliberate>
            </Fragment>
          ) : failure?.error === "deleted" ? (
            <Fragment key="deleted">
              <Deliberate onClick={throwAway}><span>{COPY.letGo}</span></Deliberate>
              <button type="button" className={styles.main} onClick={() => void save({ content, base: null, id: crypto.randomUUID() })}><span>{COPY.anew}</span></button>
            </Fragment>
          ) : (
            !asking && closes
          )}
        </div>
      </footer>
    </section>
  );
}

/** The last answer is kept, since hundreds are asked about for every letter that is typed. */
let lastCover: { timings: string; now: number; each: EntryTiming[]; covered: EntryTiming | null } | undefined;
function coverAll(timings: string, now: number) {
  if (lastCover?.timings === timings && lastCover.now === now) return lastCover;
  const each = JSON.parse(timings) as EntryTiming[];
  return (lastCover = { timings, now, each, covered: covering(each, clockAt(now)) });
}
/** Over what time many photos are, or null when that is better said in full. */
function coverWords(cover: EntryTiming, clock: Parameters<typeof roughCover>[1]): string | null {
  const rough = roughCover(cover, clock);
  return rough && `${formatGiven(rough.from, locale)} to ${rough.to === "now" ? "now" : formatGiven(rough.to, locale)}`;
}
const clockAt = (ms: number) => ({ zones: intlZones, now: fromUnixMs(ms) });
const clockNow = () => clockAt(Date.now());

function whenWords({ timing, chosen, words, unplaced }: Giving, isNow = false): string {
  if (unplaced) return words.trim();
  if (isNow && !chosen && timing.end === null) return "just now";
  if (!hasPlace(timing)) return "when?";
  return formatTiming(timing, locale, intlZones);
}
