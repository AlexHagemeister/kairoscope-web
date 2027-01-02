// What Swift calls. The line, its gestures, and the disc are the web's own code, run as they are
// (shim.ts, recorder.ts). Here is only what the web's screens do around them: what is being added, and
// what there is. Swift keeps the dates that come out of here as they are, and never reads one.

import { hide, motion, resize, screen, tick } from "./shim";
import { setLights } from "./beginning";
import { light, lightChanged } from "./light-cells";
import { createHistory, HISTORY_ITEMS } from "./history";
import { Drawing, letGo, strings } from "./recorder";
import { forget, unseen } from "./no-pictures";
import { createFaces } from "@/app/app/add/disc/faces";
import { createWheel, type Wheel } from "@/app/app/add/disc/wheel";
import { startInstrument } from "@/app/app/line/instrument";
import { createThings } from "@/app/app/line/things";
import { jewel } from "@/app/app/jewel";
import { settle } from "@/app/app/add/few-words";
import { endWords, orType, UNPLACED } from "@/app/app/add/when-words";
import { ENTRY_PROBLEMS, isBare, parseText, spokenName } from "@/core/entry";
import type { Box, Item, Picture, Room } from "@/core/layout";
import { ownTime, toMinute } from "@/core/photo";
import { takenAt } from "@/core/photo/file";
import { add, checkNewEntry, compare, diffSeconds, earliest, extent, formatGiven, formatTiming, fromUnixMs, givenAt, isSpan, latest, parseTiming, type EntryTiming, type GivenDate, type Moment } from "@/core/time";
import { deviceZone, intlZones } from "@/core/time/intl-zones";
import { HOME, momentAt, viewOf, xOf } from "@/core/view";
import {
  current, dateAt, discAt, given, goOn, isBlank, isOnTheDot, justNow, limitsOf, place, say as sayInWords, saidNothing, standing, told, toldOf, turnedTo, turnTo, unsaid,
  type Disc, type Giving, type Grain, type Side, type WhenContext,
} from "@/core/when";

/** A moment on the line, with what was said about it. What it is without, such as words, is left out. */
interface Entry {
  id: string;
  name: string;
  words?: string;
  timing: EntryTiming;
}
/** A photo of a moment. */
interface Photo {
  id: string;
  entryId: string;
  /** Where it goes among the moment's photos, lowest first. */
  place: number;
  taken?: GivenDate;
  /** Width over height. */
  ratio: number;
}
/** What one look at the line opens: a photo of a moment, or a moment that has none. */
interface Page {
  entry: string;
  photo?: string;
}

const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
const zoneNow = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;
const present = () => fromUnixMs(Date.now());
const contextNow = (): WhenContext => ({ now: present(), zones: intlZones, tz: zoneNow(), locale });

const canvas = new Drawing();
const returnText = new Drawing();
const entries = new Map<string, Entry>();
const photos = new Map<string, Photo>();
let space: Room & { boxes: Box[] } = { height: 0, top: 0, bottom: 0, boxes: [] };
let isBusy = false;
let visited: string | undefined;
/** The photo that was just put there. */
let onTop = "";

// --- what is being added, or given another date ---

interface Adding {
  giving: Giving;
  /** When a finger on the dot began it. The point for it stands there. */
  began: Moment | null;
  /** They said when, in words or on the disc. A place on the line that was only tapped is for what has no date of its own (Alex, 2027-01-01). */
  isSaid: boolean;
  /** The point under the finger that tapped there. The line may be so far out that the date it means is a decade. */
  tapped: Moment | null;
  /** Something that is on the line already. */
  changes: string | null;
  /** Photos that have no date, and nothing stands for them until someone says when. */
  asks?: true;
  context: WhenContext;
}
let adding: Adding | null = null;

/** They are typing when. The shape holds meanwhile, so that the field stays under the caret (when.tsx). */
let typing: { isStretch: boolean; before: Giving; was: Pick<Adding, "isSaid" | "tapped">; typed: string; isMore: boolean } | null = null;
const isStretch = (giving: Giving) => typing?.isStretch ?? isSpan(giving.timing);
/** What stands in the field: all of it, or of a stretch the end that is being said. */
function wordsOf({ giving, asks }: Adding): string {
  if (giving.unplaced) return giving.words.trim();
  if (isStretch(giving)) return endWords(giving.timing, giving.side, locale);
  if (isSpan(giving.timing)) return formatTiming(giving.timing, locale, intlZones);
  const date = giving.chosen ? current(giving) : null;
  return date ? formatGiven(date, locale) : asks ? "when?" : "just now";
}
/** What one end is called may not go with the other one. The account would not take that. */
const isBackwards = ({ timing, unplaced }: Giving) => !unplaced && checkNewEntry(timing, intlZones, present()) === "ends-before-start";
/** What stands beside it: both ends of a stretch, and one quiet line. */
function besideOf({ giving, context }: Adding) {
  const { timing, side, unread, unplaced, chosen } = giving;
  const date = current(giving);
  const isUnsaid = isSpan(timing) ? timing.start === "unknown" && timing.end === "unknown" : !chosen;
  const isWrong = isBackwards(giving);
  const note = isWrong ? ENTRY_PROBLEMS.ends_before_start : unplaced ? unread && UNPLACED[unread] : date && chosen ? toldOf(date, context) : isUnsaid && !typing?.typed ? orType(isStretch(giving)) : null;
  const ends = isStretch(giving) ? (["start", "end"] as const).map((end) => (unplaced && side === end ? giving.words.trim() : endWords(timing, end, locale))) : null;
  return { note: note ?? "", ends, side, whole: isSpan(timing) ? formatTiming(timing, locale, intlZones) : null, isSaid: chosen && !unplaced, waits: unplaced || isWrong };
}
function tellAs(now: Adding) {
  native.tell("when", wordsOf(now));
  native.tell("beside", JSON.stringify(besideOf(now)));
}
let fingerX = 0;
const underFinger = () => momentAt(fingerX, viewOf(instrument.heading(), present(), canvas.clientWidth));
function begin(next: Adding) {
  adding = next;
  things.setComposing(true);
  tellWhen();
}
function tellWhen() {
  if (!adding) return;
  // What was not understood, or not answered yet, is at no time, and nothing is lit for it.
  const { giving, asks } = adding;
  things.setDraft(giving.unplaced || (asks && !giving.chosen) ? null : giving.timing);
  tellAs(adding);
}
function addAt(date: GivenDate | null): boolean {
  if (adding || isBusy) return false;
  const context = contextNow();
  begin({ giving: given({ start: date ?? justNow(context), end: null }, date !== null), began: date ? null : context.now, isSaid: false, tapped: date && underFinger(), changes: null, context });
  // After that, since the library opens at the date.
  native.tell("began", date ? "then" : "now");
  return true;
}
function say(giving: Giving, isSaid: boolean, tapped: Moment | null = null) {
  if (!adding) return;
  adding = { ...adding, giving, isSaid, tapped };
  tellWhen();
}
function end() {
  adding = typing = null;
  closeDisc();
  things.setDraft(null);
  things.setComposing(false);
}

// --- the line ---

const history = createHistory(() => things);
let captionText = "";
const things = createThings(canvas as unknown as HTMLCanvasElement, HISTORY_ITEMS, {
  onOpen: (ids, picture) => (ids.length > 1 ? choose(ids) : history.has(ids[0]) ? history.open(ids[0]) : open(ids.flatMap(pagesOf), picture ?? visited)),
  onSpread: (ids, { sheets }) => open(ids.flatMap((id): Page[] => {
    const photo = photos.get(id);
    return photo ? [{ entry: photo.entryId, photo: id }] : [];
  }), sheets[0]),
  onClose: () => history.open(null),
  goTo: (gaze) => instrument.goTo(gaze),
  heading: () => instrument.heading(),
  onHistorySeen: history.seen,
  onPoint(date, isLifted) {
    native.tell("pointed", date && !isLifted ? formatGiven(date, locale) : "");
    if (!date || !isLifted) return;
    if (adding) return sayAt(date);
    native.tell("touched", "");
    if (!addAt(JSON.stringify(date) === JSON.stringify(justNow(contextNow())) ? null : date)) return;
    native.tell("alone", "");
    native.tell("settled", "");
  },
  onMark: (fine) => native.click(fine, 0.5, 0),
  canAdd: () => !adding && !isBusy,
  onAdd(date) {
    native.tell("touched", "");
    return addAt(date);
  },
  onAddAlone: () => native.tell("alone", ""),
  onAddSettled: () => native.tell("settled", ""),
  isAddUntouched: () => !isMeant,
  onAddTakenBack() {
    end();
    native.tell("taken back", "");
  },
  onTouched: () => native.tell("touched", ""),
  onSay: (date) => sayAt(date),
  onUnseen() {},
  room: () => space,
  header: () => [
    ...history.words(space.boxes[0], captionText, "300 12px Jost", 1.44, canvas.clientWidth),
    ...history.words(space.boxes[1], history.ageName, "italic 500 17px Cormorant", 0, canvas.clientWidth),
  ],
  note: () => null,
});
/** Something was done with what a tap began, so a second tap does not take it back. */
let isMeant = false;
function sayAt(date: GivenDate) {
  if (adding) say(place(adding.giving, date), adding.changes !== null, underFinger());
  turnToAnswer();
}

const instrument = startInstrument(canvas as unknown as HTMLCanvasElement, returnText as unknown as HTMLElement, things, {
  onCaption(text) {
    captionText = text;
    native.tell("caption", text);
  },
  onAge: history.age,
  onAway: (isAway) => native.tell("away", isAway ? "yes" : ""),
  onMoved: (how) => native.tell("moved", how),
  scrolls: () => false,
})!;

const photosOf = (entryId: string) =>
  [...photos.values()].filter((photo) => photo.entryId === entryId).sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1));
function pagesOf(entry: string): Page[] {
  const own = photosOf(entry);
  return own.length > 0 ? own.map(({ id }) => ({ entry, photo: id })) : [{ entry }];
}
function open(pages: Page[], picture?: string) {
  history.open(null);
  native.tell("open", JSON.stringify({ pages, at: Math.max(0, pages.findIndex(({ photo }) => photo !== undefined && photo === picture)) }));
}
/** Several are meant, such as by "and 2 more", and one of them is chosen by its name. */
function choose(ids: readonly string[]) {
  history.open(null);
  native.tell("choose", JSON.stringify([...new Set(ids)].flatMap((id) => {
    const entry = entries.get(id);
    if (!entry) return history.has(id) ? history.choice(id) : [];
    return { entry: id, name: spokenName(entry, photosOf(id).length), when: formatTiming(entry.timing, locale, intlZones) };
  })));
}
/** What came of those that were chosen together: the first and the last of them in time. */
let arrived: { first: GivenDate; last: GivenDate } | null = null;
const fromOf = (date: GivenDate) => extent(date, intlZones, present()).from;
/** How long ago an entry began, in seconds. */
const ageOf = ({ timing: { start } }: Entry) => (start === "unknown" ? Infinity : diffSeconds(present(), extent(start, intlZones, present()).from));
function lay() {
  const counts = new Map<string, number>();
  for (const { entryId } of photos.values()) counts.set(entryId, (counts.get(entryId) ?? 0) + 1);
  // One that says nothing and has no photo is not shown (API.md).
  const items = [...entries.values()].filter((entry) => !isBare(entry) || counts.has(entry.id)).map((entry): Item =>
    ({ id: entry.id, kind: "own", name: spokenName(entry, counts.get(entry.id)), ...(isBare(entry) && { unnamed: true as const }), timing: entry.timing }));
  const pictures = [...photos.values()].filter(({ entryId }) => entries.has(entryId)).map((photo): Picture => ({ ...photo, ...(photo.id === onTop && { onTop: true }) }));
  things.setOwn("me", items, pictures, false, null);
}
/** Where the point for what is being added is, in px from the left. */
function pointX({ began, giving, context }: Adding): number {
  const view = viewOf(instrument.heading(), present(), canvas.clientWidth);
  const date = current(giving);
  let at = began;
  if (!at || giving.chosen) {
    if (!date) return view.width / 2;
    const { from, to } = extent(date, context.zones, present());
    at = add(from, diffSeconds(to, from) / 2);
  }
  return Math.min(view.width, Math.max(0, xOf(at, view)));
}

// --- the disc ---

let wheel: Wheel | null = null;
let faces: ReturnType<typeof createFaces> | null = null;
let disc: { canvas: Drawing; of: Disc } | null = null;
let isAwake = false;
let before = 0;
let grain: Exclude<Grain, "minute"> = "year";

const wheelFor = ({ giving, changes }: Adding, of: Disc) => ({ disc: of, limits: limitsOf(giving, changes === null), stand: standing(of, giving) });
function openDisc(width: number, height: number, scale: number) {
  if (!adding) return;
  Object.assign(globalThis, { devicePixelRatio: scale });
  const drawing = new Drawing();
  disc = { canvas: drawing, of: discAt(adding.context) };
  faces = createFaces(drawing as unknown as HTMLCanvasElement, { words: "Cormorant", plain: "Jost" }, () => motion.matches);
  faces.lay(width, height, false);
  wheel = createWheel(wheelFor(adding, disc.of), () => motion.matches, {
    onReading: (stand) => {
      const date = stand && disc && dateAt(disc.of, stand);
      if (date && adding) tellAs({ ...adding, giving: turnedTo(adding.giving, date, adding.context) });
    },
    onRest(stand) {
      if (!adding || !disc) return;
      const date = dateAt(disc.of, stand);
      say(date ? turnedTo(adding.giving, date, adding.context) : saidNothing(adding.giving, adding.context), date !== null);
      turnToAnswer();
    },
    click: (ring, loud, late) => native.click(ring, loud, late),
    onMove: () => { isAwake = true; },
  });
  isAwake = true;
}
/** An answer that came some other way turns it there. One that it said itself stays where it came to rest. */
function turnToAnswer() {
  if (!wheel || !adding || !disc) return;
  const next = wheelFor(adding, disc.of);
  wheel.set(next);
  const { told } = wheel;
  if (next.stand.said && next.stand.said === told.said && JSON.stringify(dateAt(disc.of, next.stand)) === JSON.stringify(dateAt(disc.of, told))) return;
  wheel.go(next.stand);
}
function closeDisc() {
  // What it was turning to is what they meant.
  if (adding) wheel?.finish();
  wheel = faces = disc = null;
}
function drawDisc(time: number) {
  if (!wheel || !faces || !isAwake) return;
  const seconds = before ? Math.min(0.05, Math.max(0.001, (time - before) / 1000)) : 1 / 60;
  before = time;
  isAwake = false;
  wheel.tick(seconds);
  const isEasing = faces.draw({ disc: wheel.disc, gears: wheel.gears, at: wheel.at, stand: wheel.stand, px: wheel.px, leads: wheel.leads }, seconds);
  isAwake ||= isEasing || wheel.isMoving;
  if (!isAwake) before = 0;
}

const LATELY_S = 12 * 3600;
/** How many of the newest moments are to be seen when someone's life has just come, and how much of the screen they get. */
const NEWEST = 5;
const NEWEST_SHARE = 0.42;
/** They stand apart when there is a finger between one and the next, in px. */
const APART = 44;
let isEasingOut = false;
const KINDS = ["down", "move", "up", "cancel"] as const;

const calls = {
  strings,
  /** One frame. Says what there is to draw: 1 the line, 2 the disc, 4 the light at the beginning. */
  frame(time: number): number {
    tick(time);
    drawDisc(time);
    const has = (one: Drawing | undefined) => one?.recorder.isNew ?? false;
    return (has(canvas) ? 1 : 0) + (has(disc?.canvas) ? 2 : 0) + (lightChanged() ? 4 : 0);
  },
  /** What to draw: numbers, how many of them, and how strongly. Taken only to be drawn, since an image is sent once. */
  drawn(which: number) {
    const from = which === 1 ? canvas : disc!.canvas;
    from.recorder.isNew = false;
    from.recorder.taken = true;
    return [from.recorder.out, from.recorder.length, from.strength];
  },
  /** The light as it is now, in numbers (light-cells.ts). */
  light() {
    light.isNew = false;
    light.taken = true;
    return light.out;
  },
  /** Swift can draw it. Until then the line is plain there. */
  lights: setLights,
  letGo,
  /** `boxes` are the rows of the time in view and of its name, all across. */
  resize(width: number, height: number, top: number, bottom: number, boxes: Box[]) {
    space = { height, top, bottom, boxes };
    for (const one of [canvas, returnText]) Object.assign(one, { clientWidth: width, clientHeight: height });
    Object.assign(screen, { innerWidth: width, innerHeight: height });
    Object.assign(globalThis, { innerWidth: width, innerHeight: height });
    resize();
  },
  hide,
  /** History shows, or it does not. What is open of it goes with it. */
  history(is: boolean) {
    things.setHistoryOn(is);
    if (!is) history.open(null);
  },
  /** What is open of history closes. */
  unread: () => history.open(null),
  /** Words that are read have scrolled over the line, by this share of it. */
  covered: (share: number) => things.setCovered(share),
  /** What is said of the account ends here, from the top, or 0 when nothing is. What it covers makes way. */
  says: (bottom: number) => things.setMessage(bottom || null),
  calm(isCalm: boolean) {
    motion.matches = isCalm;
  },
  /** Something is asked under the line. */
  asks: (is: boolean) => things.setUnderTaken(is),
  /** Something else has the screen. */
  busy(is: boolean) {
    isBusy = is;
  },

  touch(kind: number, id: number, x: number, y: number, time: number, isFirst: boolean, onReturn: boolean) {
    if (kind === 0 && isFirst) isMeant = false;
    fingerX = x;
    (onReturn ? returnText : canvas).dispatch(`pointer${KINDS[kind]}`, { pointerId: id, clientX: x, clientY: y, timeStamp: time, isPrimary: isFirst, button: 0, pointerType: "touch" });
    // After the line has heard of it, so that this touch only stops it.
    if (kind === 0 && isEasingOut) {
      instrument.stay();
      isEasingOut = false;
    }
  },
  /** Whether a finger there is on the dot, so that what it will begin can get ready. */
  onDot(x: number): boolean {
    if (adding || isBusy) return false;
    const view = viewOf(instrument.heading(), present(), canvas.clientWidth);
    return isOnTheDot(momentAt(x, view), view, present());
  },
  /** As a tap on the dot does, for someone who cannot see where it is. */
  addNow() {
    history.open(null);
    native.tell("touched", "");
    if (!addAt(null)) return;
    native.tell("alone", "");
    native.tell("settled", "");
  },
  returnToNow: () => instrument.returnToNow(),

  openDisc,
  closeDisc,
  /** True when a finger that came down took hold of it. */
  turn(kind: number, id: number, x: number, y: number, time: number): boolean {
    if (!wheel || !faces) return false;
    if (kind === 0) {
      const hit = faces.hit(x, y);
      if (wheel.isHeld || !hit || isBlank({ at: wheel.at, said: null }, hit)) return false;
      grain = hit;
      wheel.down(id, hit, faces.along(hit, x, y), x, y, time);
    } else if (kind === 1) wheel.move(id, faces.along(grain, x, y), x, y, time);
    else wheel.up(id, time, kind === 3);
    return true;
  },

  /** Everything there is, as Swift kept it. */
  have(all: string) {
    const has = JSON.parse(all) as { entries: Entry[]; photos: Photo[] };
    entries.clear();
    photos.clear();
    for (const one of has.entries) {
      // From a newer Kairoscope, perhaps. It is kept as it is, and has no place here.
      if (parseTiming(one.timing).ok) entries.set(one.id, one);
      else native.log("A moment has a date that cannot be read.");
    }
    for (const one of has.photos) photos.set(one.id, one);
    lay();
  },
  meant() {
    isMeant = true;
  },
  /** A photo was taken at that time, in ms. Gives when it is, as the line keeps it, and where its point is. */
  took(ms: number): string {
    if (!adding) return "";
    const taken = givenAt(fromUnixMs(ms), "second", deviceZone, zoneNow());
    if (!adding.giving.chosen) say({ ...adding.giving, timing: { start: toMinute(taken), end: null } }, false);
    return JSON.stringify({ timing: adding.giving.timing, taken, x: pointX(adding) });
  },
  /**
   * One was chosen, and this is what its file says. It stands where it was taken, unless they said when themselves. Nothing while what
   * they say cannot be kept: their words have no place, or an end is before its beginning.
   */
  chose(when: string, fraction: string, offset: string): string {
    if (!adding || adding.giving.unplaced || isBackwards(adding.giving)) return "";
    const taken = takenAt(when || undefined, fraction || undefined, offset || undefined);
    const own = ownTime(taken, { zones: intlZones, now: present() });
    if (taken && own && !adding.isSaid) say(place(adding.giving, toMinute(taken)), false);
    return JSON.stringify({ timing: adding.giving.timing, taken: own ? taken : null, x: pointX(adding) });
  },
  /**
   * What one of several says that were chosen together: when it was taken, and the same as the line has it, which is null where that
   * is not known or is still to come.
   */
  dated(when: string, fraction: string, offset: string): string {
    const taken = takenAt(when || undefined, fraction || undefined, offset || undefined);
    const timing = ownTime(taken, { zones: intlZones, now: present() });
    return JSON.stringify(timing ? { timing, taken } : { timing: null, taken: null, isAhead: taken !== undefined });
  },
  /** What was said about when so far, for all that are chosen now: whether a place is meant, and whether it is more than where the line was touched. */
  chosen: (): string => (adding ? JSON.stringify({ timing: adding.giving.timing, hasPlace: adding.giving.chosen, isSaid: adding.isSaid }) : ""),
  /** About when that is, in ms since 1970, so that the library can open there. Nothing for just now. */
  near(): number | null {
    const date = adding?.giving.chosen ? current(adding.giving) : null;
    if (!date) return null;
    const { from, to } = extent(date, intlZones, present()), { tapped } = adding!;
    return diffSeconds(tapped ? latest(from, earliest(to, tapped)) : add(from, diffSeconds(to, from) / 2), fromUnixMs(0)) * 1000;
  },
  /** Some of those that were chosen together are on the line now. It eases out, if it `follows`, until all that came so far are in view. */
  arrive(some: string, isFirst: boolean, follows: boolean) {
    const all = JSON.parse(some) as { entries: Entry[]; photos: Photo[] };
    if (isFirst) arrived = null;
    for (const entry of all.entries) {
      entries.set(entry.id, entry);
      const { start } = entry.timing;
      if (start === "unknown") continue;
      arrived = {
        first: arrived && compare(fromOf(arrived.first), fromOf(start)) <= 0 ? arrived.first : start,
        last: arrived && compare(fromOf(arrived.last), fromOf(start)) >= 0 ? arrived.last : start,
      };
    }
    for (const photo of all.photos) photos.set(photo.id, photo);
    const one = all.entries.at(-1);
    if (follows && one && arrived && !adding) {
      const isOne = JSON.stringify(arrived.first) === JSON.stringify(arrived.last);
      things.place(one.id, one.timing, isOne ? one.timing : { start: arrived.first, end: arrived.last }, !isOne);
    }
    lay();
  },
  /** Several go at once, with their photos. */
  removeAll(ids: readonly string[]) {
    const gone = new Set(ids);
    for (const { id, entryId } of [...photos.values()]) if (gone.has(entryId)) {
      forget(id);
      photos.delete(id);
    }
    ids.forEach((id) => entries.delete(id));
    lay();
  },
  /** Asks when photos were that have no date. They may have been chosen just now, and then the line stays where it is. */
  ask() {
    const context = contextNow();
    if (adding) {
      adding = { ...adding, giving: given({ start: justNow(context), end: null }, false), isSaid: false, tapped: null, asks: true, context };
      return tellWhen();
    }
    begin({ giving: given({ start: justNow(context), end: null }, false), began: null, isSaid: false, tapped: null, changes: null, asks: true, context });
  },

  // --- typing when (InWords in when.tsx) ---

  /** They are in the field. Gives what stands there, which goes dim and is replaced whole. */
  startTyping(): string {
    if (!adding) return "";
    const { giving } = adding;
    typing = { isStretch: isSpan(giving.timing), before: giving, was: { isSaid: adding.isSaid, tapped: adding.tapped }, typed: "", isMore: false };
    return wordsOf(adding);
  },
  /** One more tap there brings back what stands there, to be changed. */
  typeMore(): string {
    if (!adding || !typing || typing.typed || !adding.giving.chosen && !adding.giving.unplaced) return "";
    const stands = wordsOf(adding);
    typing = { ...typing, typed: stands, isMore: true };
    return stands;
  },
  type(words: string) {
    if (!adding || !typing) return;
    const { giving, context } = adding;
    const next = words.trim() || typing.isMore ? sayInWords(typing.typed && giving !== typing.before ? giving : goOn(giving, context), words, context) : typing.before;
    typing = { ...typing, typed: words };
    if (words.trim()) say(next, next.chosen);
    else say(next, typing.was.isSaid, typing.was.tapped);
    turnToAnswer();
  },
  stopTyping() {
    typing = null;
    tellWhen();
  },
  /** The other end of a stretch is being said now. */
  turnSide(side: Side) {
    if (!adding) return;
    adding = { ...adding, giving: turnTo(adding.giving, side) };
    tellWhen();
    turnToAnswer();
  },
  /**
   * They are done with saying when. Gives what it is called by now: what happened may have been said in the same breath, and is the
   * title where there is none. Nothing while their words wait for a place.
   */
  said(title: string): string {
    typing = null;
    // What it is still turning to is what they meant.
    wheel?.finish();
    if (!adding || adding.giving.unplaced || isBackwards(adding.giving) || (adding.asks && !adding.giving.chosen)) return "";
    const now = told(adding.giving, title);
    adding = { ...adding, giving: now.giving };
    tellWhen();
    return JSON.stringify({ title: now.title });
  },

  /** Something was written and no photo taken. Gives when it is: just now is when the line was tapped. */
  wrote: (): string => (adding ? JSON.stringify({ timing: adding.giving.timing, x: pointX(adding) }) : ""),
  /**
   * What was written, as it can be kept: a title that outgrew its line goes to the words, and what has nothing to see in it
   * counts as not given. Or what is wrong with it, in words.
   */
  reads(title: string, more: string): string {
    const { name, words } = settle(title, more);
    const parsed = parseText(name.trim(), words.trim());
    return JSON.stringify(parsed.ok ? parsed.value : { problem: ENTRY_PROBLEMS[parsed.problem] });
  },
  /** It has landed, and the line goes home. */
  land(one: string) {
    const { entry, photo } = JSON.parse(one) as { entry: Entry; photo?: Photo };
    entries.set(entry.id, entry);
    if (photo) photos.set(photo.id, photo);
    things.place(entry.id, entry.timing);
    lay();
    end();
  },
  /** This photo lies on top of its stack, until another one does or none. */
  top(id: string) {
    if (id === onTop) return;
    onTop = id;
    lay();
  },
  /** The photo itself has come, and may be another shape than what the camera showed. */
  put(one: string) {
    const photo = JSON.parse(one) as Photo;
    if (!photos.has(photo.id)) return;
    forget(photo.id);
    photos.set(photo.id, photo);
    lay();
  },
  /** A moment that is there gets another photo, and stays where it is. */
  join(one: string) {
    const photo = JSON.parse(one) as Photo;
    if (!entries.has(photo.entryId)) return;
    photos.set(photo.id, photo);
    lay();
  },
  /** One photo goes, and its moment stays. */
  part(id: string) {
    forget(id);
    if (photos.delete(id)) lay();
  },
  unseen,
  /** Swift let these small copies go. They are asked for again when they are seen. */
  forget(ids: readonly string[]) {
    ids.forEach(forget);
  },
  /** Opens it, or gives the names of several to choose from. */
  pickOf(ids: readonly string[]) {
    const all = ids.filter((id) => entries.has(id) || history.has(id));
    if (all.length > 1) choose(all);
    else if (all.length === 1) calls.pick(all[0]);
  },
  /** Opens the one that was chosen. */
  pick(id: string) {
    if (entries.has(id)) open(pagesOf(id));
    else if (history.has(id)) history.open(id);
  },
  /**
   * Someone's life has just come, and none of it may be in view this close. The line eases out once until its newest moments are,
   * but no further than where most of them still stand apart: several of today and one from long ago would be a heap on the dot.
   * Most of them are in view in any case, also where they lie close together and long ago.
   */
  easeOut() {
    const ages = [...entries.values()].map(ageOf).filter((age) => age >= 0 && age < Infinity).sort((a, b) => a - b);
    const newest = ages.slice(0, NEWEST);
    if (newest.length === 0 || adding) return;
    // From the present to the first, and from each to the next. Those of one time never stand apart, and do not count.
    const gaps = newest.map((age, i) => age - (newest[i - 1] ?? 0)).filter((gap) => gap > 0).sort((a, b) => b - a);
    const most = gaps[Math.floor(gaps.length / 2)] ?? 0;
    const reaching = (age: number) => age / (canvas.clientWidth * NEWEST_SHARE);
    const secPerPx = Math.max(reaching(newest[Math.floor(newest.length / 2)]), Math.min(reaching(newest.at(-1)!), most / APART));
    if (secPerPx <= viewOf(instrument.heading(), present(), canvas.clientWidth).secPerPx) return;
    instrument.goTo({ ...HOME, secPerPx });
    isEasingOut = true;
  },
  /** All photos on the line, those of the newest moments first. */
  newest(): string[] {
    const ages = new Map([...entries.values()].map((entry) => [entry.id, ageOf(entry)]));
    return [...photos.values()].filter(({ entryId }) => ages.has(entryId)).sort((a, b) => ages.get(a.entryId)! - ages.get(b.entryId)! || a.place - b.place).map(({ id }) => id);
  },
  /** Looks at a moment, and opens it with that photo of it. */
  visit(id: string, photo: string) {
    visited = photo;
    things.visit(id);
    visited = undefined;
  },
  /** Whether it was so lately that another photo of it is likely taken now, and not one that is there already. */
  isLately(id: string): boolean {
    const start = entries.get(id)?.timing.start;
    return !!start && start !== "unknown" && diffSeconds(present(), extent(start, intlZones, present()).from) < LATELY_S;
  },
  /** Nobody says when any more. */
  unsay() {
    if (!adding || adding.changes) return;
    // Of a photo without a date, just now is an answer like any other.
    if (adding.asks) say(place(adding.giving, justNow(contextNow())), true);
    else say(unsaid(adding.giving, adding.context), false);
    turnToAnswer();
  },
  /** Gives something that is there another date. */
  edit(id: string) {
    const entry = entries.get(id);
    if (entry && !adding) begin({ giving: given(entry.timing, true), began: null, isSaid: true, tapped: null, changes: id, context: contextNow() });
  },
  /** Gives the date it has now. On the line it stays where it was until that is written down (land). */
  keep(): string {
    closeDisc();
    return adding?.changes && entries.has(adding.changes) ? JSON.stringify(adding.giving.timing) : "";
  },
  close: end,
  /** Something else is said about it now. */
  say(id: string, name: string, words: string) {
    const entry = entries.get(id);
    if (!entry) return;
    entries.set(id, { id, name, timing: entry.timing, ...(words && { words }) });
    lay();
  },
  /** A moment goes, and its photos with it. */
  remove(id: string) {
    for (const photo of photosOf(id)) {
      forget(photo.id);
      photos.delete(photo.id);
    }
    if (entries.delete(id)) lay();
  },
  when(id: string): string {
    const timing = entries.get(id)?.timing;
    return timing ? formatTiming(timing, locale, intlZones) : "";
  },
  /** Where the stack with this photo on top lies, or nothing. */
  lies: (id: string) => things.lies(id),
  /** The click, at 48,000 samples a second. */
  jewel: (ring: number) => [...jewel(2 * ring - 4)],
};
export type Calls = typeof calls;
Object.assign(globalThis, { kairoscope: calls });
