// What is on the line: a person's own entries and the world's history. It holds both layouts, eases
// them when they change, draws them each frame, and knows what a finger touched.
//
// The two are laid out apart, so history waits for nobody and leaves without moving an entry.

import {
  clearOf, hits, isClear, isOnlyNow, LARGEST, layout, moreItems, NAME_TALL_PX, namesClearOf, nameRise, picturesIn, prepare, SHEETS, SIDEWAYS_PX, trace, widthOf,
  type Box, type Entry, type Hit, type Item, type Layout, type Mark, type Picture, type Prepared, type Room, type Speck, type Stack,
} from "@/core/layout";
import { diffSeconds, earliest, finenessOf, hasPlace, labelBaseline, tickReach, ticks, ticksPassed, type EntryTiming, type GivenDate, type Moment, type View } from "@/core/time";
import { deviceZone, intlZones } from "@/core/time/intl-zones";
import { gazeOver, isHome, momentAt, rest, viewOf, xOf, type Gaze } from "@/core/view";
import { isOnTheDot, lookAt, lookAtPin, lookAtPut, lookAtShown, pinOf, pointedAt } from "@/core/when";
import type { Beginning } from "./beginning";
import { clearOfDot, drawFinger, drawHang, drawLife, drawMark, drawMarks, drawMore, drawPhotoCount, drawPhotoName, drawSpecks, drawStack, drawStackHair, drawTrace, nameFont, type Brush } from "./draw-things";
import { createPictures, type LoadPicture } from "./pictures";
import { createPreparer } from "./preparer";
import { between, NO_LAYOUT } from "./settle";

/** Entries slide and fade to their new places when one is added, changed, or deleted. */
const SETTLE_MS = 700;
/** Lights, dimming, and history come and go at about this pace. */
const EASE_MS = 160;
/** A person's own things are gone before the words that take their place can be read. */
const CLEAR_MS = 50;
/**
 * A tap on the line is answered at once, but the line makes room only after this, since the tap may be the first of two.
 * The same as in line.module.css. Without motion it would jump there and back, so then it waits until no second one comes.
 */
const MAKE_ROOM_MS = 160;
/** The light under a finger comes this fast, and goes at EASE_MS. */
const LIGHT_MS = 30;
/** A finger counts as sliding for this long after it last went this far. One that rests, and trembles, is not going over what flows by under it. */
const SLIDING_MS = 200;
const SLIDING_PX = 2;
/** A touched thing glows at once, before the wait that tells a tap from a double-tap is over. */
const PRESS_MS = 450;
/** Everything else, while something is open. */
const DIMMED = 0.3;
/** Something opened closes once the line has carried it this far off the screen. More than a name is long. */
const GONE_PX = 220;
/** What was just placed stays lit this long after it is in its lane. */
const PLACED_MS = 1600;
/** Something opened from elsewhere on the line may be out of sight this long, while the line goes there. */
const ARRIVING_MS = 2500;
/** Longest to wait for what was just placed to be laid out. */
const PLACING_MS = 3000;
/** A finger that slides this far up or down from where it held has changed its mind. */
const SLID_AWAY_PX = 130;
/** Once words have scrolled over this much of the line, what is under them cannot be made out, and is not there for a finger. */
const COVERED = 0.5;
/** Longest to wait for a person's photos before laying out their entries without them. The lanes would only move again. */
const PHOTOS_MS = 700;
/** A stack that is spread out goes back once the line has gone this far, a zoom by a factor of e counting as 120 px. */
const PUT_BACK_PX = 24;
/** Photos that show at once when a stack is spread out, and a row more. */
export const FIRST_SEEN = 20;
/** The photos of a stack that stand side by side when it is spread out. */
export const ACROSS = 4;
/** And held sideways. */
export const ACROSS_SIDEWAYS = 6;
/** Where a stack begins when it is spread out: at its top picture, or at its first photo when both stand in one row. */
export const beginsAt = (top: number, across: number) => (top < across ? 0 : top);
/** How tall the ruler's words are. */
const LABEL_PX = 15;
/** Longest to wait for the font before measuring names without it. */
const FONT_MS = 3000;

export interface ThingsEvents {
  /** What a tap opened. Several, when it could have meant any of them. `picture` when it was one of its photos. */
  onOpen(ids: string[], picture?: string): void;
  /** A tap on a stack: its photos, in time order, and how it lies there. */
  onSpread(pictures: string[], from: Lying): void;
  /** Nothing should be open any more. */
  onClose(): void;
  goTo(gaze: Gaze): void;
  /** Where the line is, or where it will be once it stops moving. */
  heading(): Gaze | null;
  /** Some history showed on the screen. */
  onHistorySeen(): void;
  /**
   * A finger points at a time on the line, to put something there. Null once it points at none.
   * `lifted` when it has chosen.
   */
  onPoint(date: GivenDate | null, lifted: boolean): void;
  /** A finger that points went over a tick of the line. `fine` is how fine it is, as `finenessOf` has it. */
  onMark(fine: number): void;
  /** Whether something can be added now. */
  canAdd(): boolean;
  /** A tap on the line itself, to put something there, or just now when null. At once, so it can be the first of two. True when that began something. */
  onAdd(date: GivenDate | null): boolean;
  /** No second tap followed it at once. */
  onAddAlone(): void;
  /** What it began can be touched from now on. */
  onAddSettled(): void;
  /** Whether nothing has been said there yet. */
  isAddUntouched(): boolean;
  /** It was the first of two, and what it began is not wanted. */
  onAddTakenBack(): void;
  /** Something on the line opens under a finger. */
  onTouched(): void;
  /** While something is being added, a tap says when. */
  onSay(date: GivenDate): void;
  /** What was just placed cannot be seen at this zoom, except by opening it. */
  onUnseen(id: string): void;
  /** The space there is for things, now that the screen has this height. */
  room(): Room;
  /** What stands at the top right now, in px from the top left of the screen. Asked in every frame where history reaches up to it. */
  header(): readonly Box[];
  /** What the corner says, as large as a finger finds it, in px from the top left of the screen. Null when it says nothing. Asked in every frame while it does. */
  note(): Box | null;
}

/** The middle of a stack, in px from the top left of the screen, and how tall its pictures are. */
export interface Spot {
  x: number;
  y: number;
  size: number;
}

export interface Lying extends Spot {
  /** The photos that can be seen of it, the top one first. */
  sheets: string[];
}

export type Things = ReturnType<typeof createThings>;

export function createThings(canvas: HTMLCanvasElement, history: readonly Item[], events: ThingsEvents) {
  const { fontFamily } = getComputedStyle(canvas);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const ruler = document.createElement("canvas").getContext("2d")!;
  let widths = new Map<string, number>();
  const measure = (text: string) => {
    let width = widths.get(text);
    if (width === undefined) {
      ruler.font = nameFont(fontFamily);
      widths.set(text, (width = ruler.measureText(text).width));
    }
    return width;
  };

  let owner: string | null = null;
  let items: readonly Item[] | null = null;
  /** Null until it is known what there is. */
  let photos: readonly Picture[] | null = null;
  /** Some were just added, and it is not known yet when they were taken. */
  let photosComing = false;
  let photosDue: ReturnType<typeof setTimeout> | undefined;
  const pictures = createPictures();
  let own: Prepared | null = null;
  let ownBefore: Prepared | null = null;
  let settling = 1;
  /** Came while the last change was still settling. */
  let ownNext: Prepared | null = null;
  let past: Prepared | null = null;
  /** What stands higher than this, from the top of the screen, can meet the words there. */
  let roomTop = 0;

  let ready = false;
  let size = "";
  let zone = "";
  let askedAt: Moment | null = null;

  let historyOn = true;
  let historyShown = 0;
  let open: readonly string[] = [];
  /** The stack whose photos are spread out, and where the line was then. */
  let spread: { ids: ReadonlySet<string>; view: View; now: Moment } | null = null;
  const isOpen = () => open.length > 0 || spread !== null;
  const whatIsOpen = () => `${spread ? "spread " : ""}${open.join()}`;
  /** 0 to 1, each easing on its own: everything else dims, a person's own things make room, and history does. */
  let opened = 0;
  let ownAway = 0;
  /** Photos leave more slowly while a stack is spread out, so that it is still there as they come from it. */
  let photosAway = 0;
  let worldAway = 0;
  /** The corner says something, level with the names under photos. */
  let noted = false;
  let noteShown = 0;
  let noteBox: Box | null = null;
  /** A sentence under the caption reaches down to here, from the top of the screen. */
  let message = { on: false, bottom: 0 };
  let messageShown = 0;
  let isUnderTaken = false;
  /** How much of the line long words have scrolled over, 0 to 1. */
  let covered = 0;
  let pressed: { ids: readonly string[]; until: number } | null = null;
  /** What the finger was on, and what was open, when it tapped. By the time the tap is sure, both may have changed. */
  let tapped: { found: Hit[]; view: View; now: Moment; open: string; own: Prepared | null } | null = null;
  const lights = new Map<string, number>();

  /** What is being added or changed, shown on the line itself while it has no lane. */
  let draft: EntryTiming | null = null;
  let draftEntry: Entry | null = null;
  /** When it is several photos, each time there is among them, and how many are of it. */
  let draftTimes: readonly { entry: Entry; count: number }[] = [];
  let draftShown = 0;
  let composing = false;
  /** Where they were looking when they began to add something, to go back to if they do not. */
  let cameFrom: { gaze: Gaze; now: Moment } | null = null;
  let placed: { id: string; isOneOfMany: boolean; timing: string; since: number; settledAt: number | null; lookFrom: Gaze | null } | null = null;
  /** The last one placed in this visit. Where one name speaks for several, it is its own. */
  let justAdded: string | undefined;
  let arrivesBy = 0;
  /** A finger that points at a time. `under` is what was under it in the last frame, and `moved` where and when it last went somewhere. */
  let held: { x: number; y: number; date: GivenDate | null; isNow: boolean; under: Moment | null; moved: { x: number; time: number } } | null = null;
  /** The place on the line under a finger that may be tapping it. `isNow` on the dot. */
  let touched: { x: number; date: GivenDate; isNow: boolean } | null = null;
  /** The light where a finger touches the line, also while it goes. `onDot` is how far it has gone over to the dot, 0 to 1. */
  const finger = { x: 0, onDot: 0, shown: 0, isDown: false };
  /** After a tap on the line, the line makes room from then on. `isDue` when it also has to go somewhere. */
  let makesRoomAt = 0;
  let isDue = false;

  /** When it is, as far as it was said while adding. */
  let drafted: EntryTiming | null = null;
  /** When a finger on the dot began what is being added, and where that stands on the line by now. */
  let began: Moment | null = null;
  let pin: Moment | null = null;
  /** The date the pin is for. It stays with that, however long ago it is by now. */
  let pinned = "";
  let holding = false;
  /** The present, when the line last stood at it while adding. That is where it stopped, unless someone has moved it since. */
  let stopped: Moment | null = null;
  let last: { view: View; now: Moment; time: number; height: number; layout: Layout } | null = null;
  /** Where the stacks lie, also while they are away. */
  let lying: readonly Stack[] = [];

  const preparer = createPreparer((prepared) => {
    if (!items) return;
    if (settling < 1) ownNext = prepared;
    else settleTo(prepared);
  });

  function settleTo(prepared: Prepared | null) {
    ownBefore = own;
    own = prepared;
    ownNext = null;
    settling = 0;
  }

  function prepareOwn(now: Moment) {
    if (!ready || !size || !items || ((!photos || photosComing) && photosDue !== undefined)) return;
    if (items.length === 0) {
      preparer.drop();
      ownNext = null;
      if (own) settleTo(null);
    } else {
      preparer.ask({ items, photos: photos ?? [], now, room: events.room(), justAdded, measure });
    }
  }

  function prepareAll(now: Moment) {
    if (!ready) return;
    askedAt = now;
    zone = zoneName();
    const room = events.room();
    roomTop = room.top;
    past = prepare(history, { zones: intlZones, now, room, measure });
    prepareOwn(now);
  }

  const font = document.fonts.load(nameFont(fontFamily)).catch(() => {});
  const begin = () => {
    // The names may have been measured in another face.
    widths = new Map();
    ready = true;
    size = "";
  };
  const patience = setTimeout(begin, FONT_MS);
  void font.then(() => {
    clearTimeout(patience);
    begin();
  });

  function entryOf(id: string): Entry | undefined {
    const byId = (entry: Entry) => entry.item.id === id;
    return own?.own.find(byId) ?? past?.history.find(byId);
  }
  /** Looked up once, not in every frame. */
  let openEntries: { from: unknown[]; entries: Entry[] } = { from: [], entries: [] };
  function entriesOpen(): Entry[] {
    const from = [open, own, past];
    if (from.some((part, i) => part !== openEntries.from[i])) {
      openEntries = { from, entries: open.flatMap((id) => entryOf(id) ?? []) };
    }
    return openEntries.entries;
  }

  function ownLayout(view: View, now: Moment, elapsed: number): Layout {
    if (settling < 1) {
      settling = Math.min(1, settling + elapsed / SETTLE_MS);
      if (settling === 1) {
        ownBefore = null;
        if (ownNext) settleTo(ownNext);
      }
    }
    const is = own ? layout(own, view, now) : NO_LAYOUT;
    if (settling === 1) return is;
    const was = ownBefore ? layout(ownBefore, view, now) : NO_LAYOUT;
    return between(was, is, settling * settling * (3 - 2 * settling), placed?.id);
  }

  /** How far the line has gone since a stack was spread out. */
  function goneFrom({ view: then, now: at }: NonNullable<typeof spread>, view: View, now: Moment): number {
    // Left alone it keeps its distance from now, or near the Big Bang its time.
    const still = Math.min(Math.abs(diffSeconds(view.center, then.center)), Math.abs(diffSeconds(view.center, now) - diffSeconds(then.center, at)));
    return still / view.secPerPx + 120 * Math.abs(Math.log(view.secPerPx / then.secPerPx));
  }

  /** On the line itself: from the first to the last of the photos that are spread out. */
  function traceOf(ids: ReadonlySet<string>, view: View, now: Moment): Mark | null {
    const theirs = own?.pictures?.placed.filter(({ picture }) => ids.has(picture.id)) ?? [];
    if (theirs.length === 0) return null;
    const xAt = (at: Moment) => Math.max(-40, Math.min(view.width + 40, view.width / 2 + diffSeconds(earliest(at, now), view.center) / view.secPerPx));
    const [left, right] = [xAt(theirs[0].anchor), xAt(theirs[theirs.length - 1].anchor)];
    return {
      item: SPREAD, span: false, lane: -1, y: 0, left, right, size: 1, stops: [{ x: left, alpha: 1 }, { x: right, alpha: 1 }],
      dot: right - left < 6 ? 1 : 0, center: (left + right) / 2, opacity: 1, name: null,
    };
  }

  /** Only its place matters, which is the same however it is laid out. */
  function entryFor(timing: EntryTiming, now: Moment): Entry | null {
    const item: Item = { id: "draft", kind: "own", name: "", timing };
    return prepare([item], { zones: intlZones, now, room: events.room(), measure: () => 0 }).own[0] ?? null;
  }

  /** Follows what was just placed until it is in its lane, and says so when it has none. */
  function followPlaced(time: number, mine: Layout, view: View, now: Moment) {
    if (!placed) return;
    const { id, isOneOfMany, timing, since } = placed;
    // After a change of date it is laid out where it was until the new layout comes.
    const entry = own?.own.find(({ item }) => item.id === id && JSON.stringify(item.timing) === timing);
    if (own && entry) {
      lookAgain(entry, view, now);
      // The line may still be on its way there, and what shows now says nothing about what will.
      if (settling < 1 || !hasArrived(view, now)) return;
      placed.settledAt ??= time;
      if (placed.settledAt === time && !mine.marks.some((mark) => mark.item.id === id && mark.opacity > 0.4) && !mine.hangs.some(({ item, also, opacity }) => opacity > 0.4 && [item, ...also].some((one) => one.id === id)) && !mine.stacks.some(({ sheets: [top] }) => top.picture.entryId === id && top.opacity > 0.4)) {
        placed = null;
        // One that is only photos shows as them, and of several none is meant more than the others.
        if (!isOneOfMany && own.own.some(({ item }) => item.id === id && item.name)) events.onUnseen(id);
      } else if (time - placed.settledAt > PLACED_MS) placed = null;
    } else if (time - since > PLACING_MS) placed = null;
  }
  /**
   * Going on since nobody knows when, it has no place of its own to look at: where it shows depends on the lane it got, which
   * is known only now. Not for someone who has moved the line meanwhile.
   */
  function lookAgain({ item, place }: Entry, view: View, now: Moment) {
    const from = placed?.lookFrom;
    if (!placed || !from) return;
    placed.lookFrom = null;
    const heading = events.heading();
    if (!isOnlyNow(item) || !place?.name || !heading || heading.secPerPx !== from.secPerPx || diffSeconds(heading.offset, from.offset) !== 0) return;
    const gaze = lookAtShown(item.timing, viewOf(heading, now, view.width), intlZones, now, place.name);
    if (gaze) events.goTo(gaze);
  }
  function hasArrived(view: View, now: Moment) {
    const heading = events.heading();
    if (!heading) return true;
    const { center, secPerPx } = viewOf(heading, now, view.width);
    return secPerPx === view.secPerPx && diffSeconds(center, view.center) === 0;
  }
  /** Until it is in its lane, its place on the line stays lit. */
  const isPlacing = () => placed !== null && placed.settledAt === null;

  /** A click for each tick that a sliding finger has gone over since the last frame, also when it flowed by under the finger. */
  function hearTicks(view: View, time: number) {
    if (!held) return;
    const under = held.date && momentAt(held.x, view);
    if (under && held.under && time - held.moved.time < SLIDING_MS) {
      for (const { interval } of ticksPassed(ticks(view, deviceZone, locale), xOf(held.under, view), held.x)) events.onMark(finenessOf(interval));
    }
    held.under = under;
  }

  function draw(ctx: CanvasRenderingContext2D, view: View, now: Moment, height: number, beginning: Beginning) {
    const time = performance.now();
    const elapsed = last ? Math.min(100, time - last.time) : 0;
    const ease = (from: number, to: number, pace = EASE_MS) => {
      const eased = to + (from - to) * Math.exp(-elapsed / pace);
      return Math.abs(eased - to) < 0.004 ? to : eased;
    };
    // A clock set back would leave things standing after now.
    if (ready && (size !== `${view.width} ${height}` || (askedAt && diffSeconds(now, askedAt) < -1))) {
      size = `${view.width} ${height}`;
      prepareAll(now);
    }

    const pointing = held !== null;
    const heading = composing ? events.heading() : null;
    if (heading && isHome(heading)) stopped = view.center;
    // Under a finger on the dot it is always now.
    if (!composing && (held ?? touched)?.isNow) pin = now;
    hearTicks(view, time);
    const isAdding = composing && time >= makesRoomAt;
    opened = ease(opened, isOpen() || isAdding || pointing ? 1 : 0);
    draftShown = ease(draftShown, (draft && (composing || pointing || touched)) || (draft && isPlacing() && settling === 1) ? 1 : 0);
    historyShown = past ? ease(historyShown, historyOn ? 1 : 0) : 0;
    // Words, and what is being added, come up under the ruler, where a person's own things are. Those
    // leave altogether, for a finger too. While adding, the line stands too near the top for history.
    const makesRoom = isOpen() || isAdding || isUnderTaken;
    ownAway = ease(ownAway, makesRoom ? 1 : 0, makesRoom ? CLEAR_MS : EASE_MS);
    photosAway = ease(photosAway, makesRoom ? 1 : 0, makesRoom && !spread ? CLEAR_MS : EASE_MS);
    worldAway = ease(worldAway, isAdding ? 1 : 0);
    noteShown = ease(noteShown, noted ? 1 : 0);
    // Where it was, while the names come back.
    if (noted) noteBox = events.note() ?? noteBox;
    messageShown = ease(messageShown, message.on ? 1 : 0);
    const isUnderMessage = ({ y, name }: Mark) => height / 2 + y - topOf(Math.max(LARGEST, name?.size ?? 0)) < message.bottom;
    const historyOpacity = historyShown * (1 - worldAway);
    const ownOpacity = 1 - ownAway;
    const mine = ownLayout(view, now, elapsed);
    let world = past && historyOpacity > 0 ? layout(past, view, now, mine.rise) : NO_LAYOUT;
    /** On low screens the names over the line can meet the words at the top. */
    const isHigh = ({ y, name }: Mark) => name !== null && height / 2 + y - topOf(name.size) < roomTop;
    let { marks } = mine;
    if (world.marks.some(isHigh) || marks.some(isHigh)) {
      const header = events.header().map((box) => fromLine(box, height));
      world = { ...world, marks: clearOf(world.marks, header) };
      marks = clearOf(marks, header);
    }
    lying = mine.stacks;
    const stacks = noteShown > 0 && noteBox ? namesClearOf(mine.stacks, fromLine(noteBox, height), noteShown) : mine.stacks;
    followPlaced(time, mine, view, now);
    // What is over the line stays there, dimmed, while words are under it. While adding, the line stands too near the top for it.
    const overLine = 1 - worldAway;
    const shown: Layout = {
      marks: [...fade(world.marks, historyOpacity), ...fade(marks, overLine)].map((mark) => (messageShown > 0 && isUnderMessage(mark) ? { ...mark, opacity: mark.opacity * (1 - messageShown) } : mark)),
      life: mine.life && { ...mine.life, opacity: mine.life.opacity * overLine },
      hangs: fade(mine.hangs, ownOpacity),
      stacks: photosAway === 0 ? stacks : photosAway === 1 ? [] : stacks.map((stack) => ({ ...stack, passing: stack.passing || photosAway > 0.7, counted: stack.counted * (1 - photosAway), hair: stack.hair * ownOpacity, name: stack.name && { ...stack.name, opacity: stack.name.opacity * ownOpacity }, sheets: fade(stack.sheets, 1 - photosAway) })),
      specks: fade(mine.specks, overLine),
      more: mine.more && { ...mine.more, opacity: mine.more.opacity * (mine.more.y > 0 ? ownOpacity : overLine) * (height / 2 + mine.more.y - LABEL_PX < message.bottom ? 1 - messageShown : 1) },
      rise: mine.rise,
    };
    const isResized = last !== null && last.view.width !== view.width;
    last = { view, now, time, height, layout: shown };
    if ((isResized && composing) || isDue) showDrafted();

    const lit = new Set(open);
    if (placed) lit.add(placed.id);
    if (pressed && time < pressed.until) for (const id of pressed.ids) lit.add(id);
    for (const id of lit) if (!lights.has(id)) lights.set(id, 0);
    for (const [id, light] of lights) {
      const next = ease(light, lit.has(id) ? 1 : 0);
      if (next === 0 && !lit.has(id)) lights.delete(id);
      else lights.set(id, next);
    }

    const brush: Brush = { ctx, cy: height / 2, beginning };
    const dimmed = 1 - (1 - DIMMED) * opened;
    ctx.save();
    ctx.font = nameFont(fontFamily);
    ctx.textBaseline = "alphabetic";
    // A touched stack lights the times of all it holds.
    const glowing = shown.stacks.flatMap(({ ranges, sheets: [{ picture }] }) => {
      const light = Math.max(lights.get(picture.entryId) ?? 0, lights.get(`stack ${picture.id}`) ?? 0);
      return light > 0 ? [{ ranges, light }] : [];
    });
    const points = own?.points ?? [];
    /** A touched name lights its point, and a touched picture those of all it holds. */
    const lightOf = ({ range: [first, end] }: Speck) => {
      let light = 0;
      for (let i = first; i < end && lights.size > 0; i++) {
        const { entryId, picture } = points[i] ?? {};
        if (entryId !== undefined) light = Math.max(light, lights.get(entryId) ?? 0);
        if (picture != null) for (const one of glowing) if (one.light > light && one.ranges.some(([from, to]) => picture >= from && picture < to)) light = one.light;
      }
      return light;
    };
    for (const hang of shown.hangs) {
      const light = Math.max(...[hang.item, ...hang.also].map(({ id }) => lights.get(id) ?? 0));
      drawHang(brush, hang, dimmed + (1 - dimmed) * light, light);
    }
    for (const stack of shown.stacks) drawStackHair(brush, stack, dimmed);
    drawSpecks(brush, shown.specks, xOf(now, view), dimmed, lightOf);
    if (shown.life) drawLife(brush, shown.life, dimmed);
    for (const mark of shown.marks) {
      const light = lights.get(mark.item.id) ?? 0;
      drawMark(brush, mark, mark.opacity * (dimmed + (1 - dimmed) * light), light);
    }
    pictures.want(shown.stacks.flatMap(({ sheets, size }) => sheets.slice(0, SHEETS).map(({ picture, width }) => ({ id: picture.id, ratio: width / size }))), time);
    for (const stack of shown.stacks) {
      const all = lights.get(`stack ${stack.sheets[0].picture.id}`) ?? 0;
      drawStack(brush, stack, dimmed, (entryId) => Math.max(all, lights.get(entryId) ?? 0), pictures.get);
      drawPhotoCount(brush, stack, dimmed, fontFamily);
      const light = lights.get(stack.sheets[0].picture.entryId) ?? 0;
      drawPhotoName(brush, stack, dimmed + (1 - dimmed) * light, light);
    }
    if (shown.more) drawMore(brush, shown.more, dimmed);
    const traced = entriesOpen();
    for (const entry of traced) {
      const on = trace(entry, view, now);
      if (on) drawTrace(brush, on, opened, traced.length === 1);
    }
    if (spread) {
      const on = traceOf(spread.ids, view, now);
      if (on) drawTrace(brush, on, opened, true);
      if (goneFrom(spread, view, now) > PUT_BACK_PX) events.onClose();
    }
    if (draftTimes.length > 0 && draftShown > 0) {
      const small: { x: number; count: number }[] = [];
      for (const { entry, count } of draftTimes) {
        const on = trace(entry, view, now);
        // A loose time is as wide and as soft as it is for one photo. A mark is for what is narrower than one.
        if (on?.dot === 1 && draftTimes.length > 1) small.push({ x: on.center, count });
        else if (on) drawTrace(brush, on, draftShown, draftTimes.length === 1);
      }
      drawMarks(brush, small, draftShown);
    } else if (draftEntry && draftShown > 0) {
      const on = trace(draftEntry, view, now);
      const x = pin && xOf(pin, view);
      // It comes out from under the dot as that moves on.
      if (on && x !== null) drawTrace(brush, { ...on, left: x, right: x, center: x, dot: 1 }, draftShown * clearOfDot(x, xOf(now, view)), true);
      else if (on) drawTrace(brush, on, draftShown, true);
    }
    const down = held?.date ? held : touched;
    if (down && !finger.isDown) finger.onDot = down.isNow ? 1 : 0;
    if (down) finger.x = down.x;
    finger.onDot = ease(finger.onDot, (down ? down.isNow : finger.onDot > 0.5) ? 1 : 0, LIGHT_MS);
    finger.isDown = down !== null;
    finger.shown = ease(finger.shown, down ? 1 : 0, down ? LIGHT_MS : EASE_MS);
    if (finger.shown > 0) drawFinger(brush, finger.x, xOf(now, view), finger.onDot, finger.shown);
    ctx.restore();

    if (open.length > 0) {
      const wider = { ...view, width: view.width + 2 * GONE_PX };
      if (!entriesOpen().some((entry) => trace(entry, wider, now))) {
        if (time > arrivesBy) events.onClose();
      } else arrivesBy = 0;
    }
    if (historyOpacity > 0.9 && world.marks.some((mark) => mark.opacity > 0.5)) events.onHistorySeen();
  }

  /** `y` from the top of the screen. */
  const at = (x: number, y: number): Hit[] => (last && covered < COVERED ? hits(last.layout, x, y - last.height / 2) : []);

  function onReturn() {
    // A trip can change the zone, and with it where "today" is.
    if (!document.hidden && zone && zone !== zoneName()) size = "";
  }
  document.addEventListener("visibilitychange", onReturn);

  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
  /** What a place on the screen means. */
  const pointed = (x: number): GivenDate | null => {
    if (!last) return null;
    const { view, now } = last;
    return pointedAt(momentAt(x, view), view, { now, zones: intlZones, tz: zoneName(), locale });
  };
  const isNow = (x: number) => last !== null && isOnTheDot(momentAt(x, last.view), last.view, last.now);
  /** The line itself, as far up and down as its tallest tick, where nothing else is near. */
  const isOnLine = (x: number, y: number) =>
    last !== null && Math.abs(y - last.height / 2) <= tickReach(1, last.height) && covered < COVERED && isClear(last.layout, x, y - last.height / 2);
  function untouch() {
    if (!touched) return;
    touched = null;
    if (!composing && !held && !isPlacing()) setDraft(null);
  }
  function timesOf(each: readonly EntryTiming[], now: Moment) {
    const times = new Map<string, { timing: EntryTiming; count: number }>();
    for (const timing of each) {
      const key = JSON.stringify(timing);
      times.set(key, { timing, count: (times.get(key)?.count ?? 0) + 1 });
    }
    return [...times.values()].flatMap(({ timing, count }) => {
      const entry = hasPlace(timing) && entryFor(timing, now);
      return entry ? [{ entry, count }] : [];
    });
  }
  /** Also after the phone was turned, or the disc took a part of the width. */
  function showDrafted() {
    isDue = performance.now() < makesRoomAt;
    if (isDue) return;
    const heading = events.heading();
    if (!drafted || !last) return;
    const view = heading ? viewOf(heading, last.now, last.view.width) : last.view;
    const gaze = pin ? lookAtPin(pin, view, last.now) : lookAt(drafted, view, intlZones, last.now);
    if (gaze) events.goTo(gaze);
  }
  function setDraft(timing: EntryTiming | null, each: readonly EntryTiming[] = []) {
    draft = timing;
    // They stay while the marks fade.
    if (timing) draftTimes = last ? timesOf(each, last.now) : [];
    if (timing && hasPlace(timing) && last && ready) draftEntry = entryFor(timing, last.now);
    else if (timing) draftEntry = null;
  }
  function point(date: GivenDate | null, lifted: boolean) {
    if (!composing) {
      if (held && !held.isNow) pin = null;
      setDraft(date && { start: date, end: null });
    }
    events.onPoint(date, lifted);
  }

  if (process.env.NODE_ENV === "development") Object.assign(window, { line: { seen: () => last } });
  return {
    draw,
    /** On the smallest phones a sentence of two lines reaches down to them, and they make way like history. */
    rulerWords: (height: number) => (height / 2 + labelBaseline(1, height) - LABEL_PX < message.bottom ? 1 - messageShown : 1),

    hold(x: number, y: number) {
      const date = pointed(x);
      // On something that is there already, a finger is about that and not about adding.
      if (!date || isOpen() || (!composing && at(x, y).length > 0)) return false;
      touched = null;
      held = { x, y, date, isNow: isNow(x), under: null, moved: { x, time: -Infinity } };
      point(date, false);
      return true;
    },
    holdMove(x: number, y: number) {
      if (!held) return;
      const date = Math.abs(y - held.y) > SLID_AWAY_PX ? null : pointed(x);
      if (Math.abs(x - held.moved.x) >= SLIDING_PX) held.moved = { x, time: performance.now() };
      held.x = x;
      held.isNow = isNow(x);
      if (JSON.stringify(date) === JSON.stringify(held.date)) return;
      held.date = date;
      point(date, false);
    },
    holdEnd() {
      const date = held?.date ?? null;
      if (!composing) began = pin = date && held?.isNow && last && events.canAdd() ? last.now : null;
      held = null;
      point(date, date !== null);
    },
    holdCancel() {
      held = null;
      point(null, false);
    },

    /** The line stands still on what is being added, and the present moves on. Not before it has made room: a second tap may take it back. */
    holds: () => holding && performance.now() >= makesRoomAt,
    /** Something is being added or changed: the rest steps back, and the line takes it in. */
    setComposing(on: boolean) {
      if (on === composing) return;
      composing = holding = on;
      const here = events.heading();
      if (!on) {
        began = null;
        pinned = "";
      }
      if (!last || !here) return;
      // The line may hold from the next frame on.
      stopped = isHome(here) ? last.now : null;
      if (on) cameFrom = { gaze: here, now: last.now };
      else if (cameFrom) {
        // Near the Big Bang they were looking at a time, and elsewhere at so long ago.
        const back = rest(cameFrom.gaze, cameFrom.now, last.now);
        // Also by less than a px, which is far once they are closer in.
        if (here.secPerPx !== back.secPerPx || diffSeconds(here.offset, back.offset) !== 0) events.goTo(back);
        cameFrom = null;
      }
    },
    /** When it is, as far as the person has said. The line goes there, unless it can be seen already. `each` is when each of several photos is. */
    setDraft(timing: EntryTiming | null, each?: readonly EntryTiming[]) {
      setDraft(timing, each);
      drafted = timing;
      const key = JSON.stringify(timing);
      if (timing && !(pin && key === pinned)) pin = began && last && pinOf(timing, began, intlZones, last.now);
      pinned = key;
      showDrafted();
    },
    /** Opens one of the person's own, wherever on the line it is. */
    visit(id: string) {
      const entry = own?.own.find(({ item }) => item.id === id);
      const gaze = entry && last && lookAtShown(entry.item.timing, last.view, intlZones, last.now, entry.place?.name);
      arrivesBy = performance.now() + ARRIVING_MS;
      if (gaze) events.goTo(gaze);
      events.onOpen([id]);
    },
    /** It is saved, and will be among the entries at once. `all` is what there is to see, when it was one of several. */
    place(id: string, timing: EntryTiming, all = timing, isOneOfMany = false) {
      const rested = stopped ? [stopped, ...(pin ? [pin] : [])] : [];
      cameFrom = null;
      holding = false;
      justAdded = id;
      const gaze = last && lookAtPut(all, last.view, intlZones, last.now, rested);
      if (gaze) events.goTo(gaze);
      placed = { id, isOneOfMany, timing: JSON.stringify(timing), since: performance.now(), settledAt: null, lookFrom: events.heading() };
    },

    touch(x: number, y: number) {
      untouch();
      if (composing || isOpen() || !last || !isOnLine(x, y) || !events.canAdd()) return;
      const date = pointed(x);
      if (!date) return;
      touched = { x, date, isNow: isNow(x) };
      // What was just put up is still lit on its way to its lane.
      if (isPlacing()) return;
      if (!touched.isNow) pin = null;
      setDraft({ start: date, end: null });
    },
    untouch,
    alone() {
      makesRoomAt = 0;
      events.onAddAlone();
    },
    settled: events.onAddSettled,
    mayTakeBack: events.isAddUntouched,
    takeBack(): Gaze | null {
      makesRoomAt = 0;
      isDue = false;
      const back = cameFrom && last && rest(cameFrom.gaze, cameFrom.now, last.now);
      // The return goes on from there, so nothing else brings them back.
      cameFrom = null;
      events.onAddTakenBack();
      return back;
    },

    press(x: number, y: number): boolean {
      tapped = null;
      if (composing || !last) return false;
      if (touched) {
        makesRoomAt = calm.matches ? Infinity : performance.now() + MAKE_ROOM_MS;
        began = pin = touched.isNow ? last.now : null;
        const isAdded = events.onAdd(touched.isNow ? null : touched.date);
        touched = null;
        if (isAdded) return true;
        began = null;
        makesRoomAt = 0;
      }
      // While photos are spread out, a finger beside them only puts them back.
      const found = spread ? [] : at(x, y);
      tapped = { found, view: last.view, now: last.now, open: whatIsOpen(), own };
      const [first, ...others] = found;
      if (first && "mark" in first && others.length === 0) {
        pressed = { ids: [first.mark.item.id], until: performance.now() + PRESS_MS };
      }
      if (first && "hang" in first && others.length === 0) pressed = { ids: [first.hang.item, ...first.hang.also].map(({ id }) => id), until: performance.now() + PRESS_MS };
      if (first && "stack" in first) {
        pressed = { ids: litBy(first.stack, own, last.view), until: performance.now() + PRESS_MS };
        // It is known only a little later that this is a tap. What it would show is on its way by then.
        const inside = own?.pictures ? picturesIn(own.pictures, first.stack, last.view) : [];
        const begin = beginsAt(inside.findIndex(({ id }) => id === first.stack.sheets[0].picture.id), last.height <= SIDEWAYS_PX ? ACROSS_SIDEWAYS : ACROSS);
        pictures.hurry(inside.slice(begin, begin + FIRST_SEEN)
          .map((picture) => ({ id: picture.id, ratio: widthOf(picture, 1) })));
      }
      return false;
    },

    tap(x: number) {
      if (composing) {
        const date = pointed(x);
        if (date) events.onSay(date);
        return;
      }
      if (!tapped) return;
      const { found, view, now, open: wasOpen, own } = tapped;
      if (found.length === 0) {
        // It meant to close what was open. A phone may have given the same touch to the words beside it, and they did.
        if (wasOpen === whatIsOpen()) events.onClose();
        return;
      }
      const [first] = found;
      if ("mark" in first || "hang" in first) {
        const ids = found.flatMap((hit) => ("mark" in hit ? hit.mark.item.id : "hang" in hit ? [hit.hang.item, ...hit.hang.also].map(({ id }) => id) : []));
        // The one that is open already: the second tap puts it away.
        if (ids.length === 1 && ids[0] === wasOpen) events.onClose();
        else {
          events.onTouched();
          events.onOpen(ids);
        }
      } else if (!own) {
        events.onClose();
      } else if ("stack" in first) {
        const inside = own.pictures ? picturesIn(own.pictures, first.stack, view) : [];
        if (inside.length === 0) return;
        events.onTouched();
        const { x, y, size, sheets } = first.stack;
        const { entryId } = inside[0];
        // A moment is its pictures, however many: this opens it.
        const isMoment = own.own.some((entry) => entry.item.id === entryId && entry.pictured !== null) && inside.every((one) => one.entryId === entryId);
        if (inside.length === 1 || isMoment) return events.onOpen([entryId], inside.find(({ id }) => id === sheets[0].picture.id)?.id ?? inside[0].id);
        const height = last?.height ?? 0;
        events.onSpread(inside.map(({ id }) => id), { x, y: height / 2 + y, size, sheets: sheets.slice(0, SHEETS).map(({ picture }) => picture.id) });
      } else if ("more" in first) {
        events.onTouched();
        events.onOpen(moreItems(own, view, now).map((item) => item.id));
      } else {
        events.onTouched();
        events.onClose();
        events.goTo(gazeOver(own.life!.from, own.life!.to, LIFE_SHARE, now, view.width));
      }
    },

    /** Whose entries, and what they are. One person's leave the screen at once, before another's come. */
    setOwn(person: string | null, next: readonly Item[], theirs: readonly Picture[] | null, coming: boolean, load: LoadPicture | null) {
      if (person !== owner) {
        preparer.drop();
        pictures.clear();
        own = ownBefore = ownNext = null;
        settling = 1;
      }
      // Entries and photos are read apart, and usually come within a moment of each other. So do an entry and what a new
      // photo says of itself, and then the entry sinks to its lane under them at once.
      if (person !== owner || (coming && !photosComing)) {
        clearTimeout(photosDue);
        photosDue = setTimeout(() => {
          photosDue = undefined;
          // Where they came in time it is done already, and doing it again would hold the line up on a phone.
          if (!photos || photosComing) prepareOwn(last?.now ?? askedAt!);
        }, PHOTOS_MS);
      }
      photosComing = coming;
      owner = person;
      items = person === null ? null : next;
      photos = person === null ? null : theirs;
      pictures.setLoad(load);
      prepareOwn(last?.now ?? askedAt!);
    },
    /** The corner says something, or no longer does. */
    setNoted(on: boolean) {
      noted = on;
    },
    /** How much of the line words have scrolled over, 0 to 1. */
    setCovered(share: number) {
      covered = share;
    },
    /** Where a sentence under the caption ends, or null when there is none. What it covers makes way. */
    setMessage(bottom: number | null) {
      message = { on: bottom !== null, bottom: bottom ?? message.bottom };
    },
    /** Words of someone else's making are under the line, such as a question, and what hangs there makes way as for any words. */
    setUnderTaken(is: boolean) {
      isUnderTaken = is;
    },
    setHistoryOn(on: boolean) {
      historyOn = on;
    },
    setOpen(ids: readonly string[]) {
      open = ids;
    },
    /** What the line holds of a photo, to begin with elsewhere. */
    held: (id: string) => pictures.get(id)?.image,
    /** Where the stack with this photo on top lies now. The phone may have been turned since it was spread out. Null when it is not on the screen. */
    lies(id: string): Spot | null {
      const stack = lying.find(({ sheets: [top] }) => top.picture.id === id);
      if (!stack || !last) return null;
      const { x, y, size, sheets: [{ width }] } = stack;
      return x + width / 2 > 0 && x - width / 2 < last.view.width ? { x, y: last.height / 2 + y, size } : null;
    },
    /** The photos of the stack that is spread out, or null when none is. */
    setSpread(ids: readonly string[] | null) {
      spread = ids && last && { ids: new Set(ids), view: last.view, now: last.now };
    },
    stop() {
      clearTimeout(patience);
      clearTimeout(photosDue);
      pictures.clear();
      document.removeEventListener("visibilitychange", onReturn);
      preparer.stop();
      ready = false;
    },
  };
}

/** What lights up under a finger: the stack, and the entry too when all of it is from one. */
function litBy(stack: Stack, own: Prepared | null, view: View): string[] {
  const entries = new Set(own?.pictures ? picturesIn(own.pictures, stack, view).map(({ entryId }) => entryId) : []);
  return [`stack ${stack.sheets[0].picture.id}`, ...(entries.size === 1 ? entries : [])];
}
/** A life that is gone to spreads over this much of the screen, which leaves room for names. */
const LIFE_SHARE = 0.6;
const SPREAD: Item = { id: "spread", kind: "own", name: "", timing: { start: "unknown", end: "ongoing" } };

const fade = <T extends { readonly opacity: number }>(things: readonly T[], share: number): readonly T[] =>
  share === 1 ? things : share === 0 ? [] : things.map((thing) => ({ ...thing, opacity: thing.opacity * share }));
/** A box on the screen, as the layout has it. Part by part, since what the page measures cannot be spread. */
const fromLine = ({ left, right, top, bottom }: Box, height: number): Box => ({ left, right, top: top - height / 2, bottom: bottom - height / 2 });
/** How far a name of that size reaches over its shape, with a little room. */
const topOf = (size: number) => nameRise(size) + NAME_TALL_PX * size + 2;
const zoneName = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
