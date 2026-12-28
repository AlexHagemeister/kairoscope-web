/**
 * What shows on the line: which entries and which history, where, and how strongly. Pure. It says
 * where things go and never draws them. A native app reuses it or rebuilds it from this note.
 *
 *   const prepared = prepare(items, { zones, now, room, measure });  // when the data or height changes
 *   const { marks, groups, more } = layout(prepared, view, now);     // every frame
 *   hit(...)                                                         // when a finger taps
 *
 * THE SIDES. A person's own entries stand above the ruler, history below its labels. So history can
 * never take room from an entry, and turning history off is leaving it out of `items`.
 *
 * LANES AND WINDOWS. Each item gets one lane, for good, and a window of zooms in which it shows
 * there. Both come from the dates and the names alone, never from what is on the screen, so nothing
 * changes as you travel, and nothing ever moves to another lane. Two neighbors in a lane touch at
 * one exact zoom, which is where the lesser one's window ends. Its name has a window of its own
 * inside that one, so names go before shapes. Everything fades inside its window and is gone at the
 * edge, so nothing pops, and nothing overlaps even while it fades.
 *
 * Adding or deleting an entry is new data, and can move others to new lanes. Whoever draws can ease it.
 *
 * WHO GOES FIRST. Own spans, longest first, in the lower half of the lanes. Then own events in any
 * lane, loosest first, and next the ones that stand most alone. Then spans that found no room below,
 * or would never be seen whole there, take what lanes are free. A span with no room at any zoom is
 * only ever counted. History goes by importance, and the older first between equals.
 *
 * SCALE. Far inside a loose event or a long span, it gives its lane to closer things that need it.
 * If nothing does, it stays. History far out of scale always leaves, so up close the line is a clock
 * and the person's own.
 *
 * GROUPS. An own entry that does not show is counted, always: at its place on the line in a group,
 * or, if it is so long up close that it has no one place, in `more`. Exactly one of the three holds
 * for every own entry at every zoom. When two groups are about to join, the smaller number fades out
 * and the larger one takes over its count, then slides to the middle of both. A number stands at the
 * middle of what it counts, up to about 100 px from any one entry. So an entry at the edge of the
 * screen can be counted by a number just past it.
 *
 * SHAPES are strengths along a length. A loose date is a slope as long as the date is loose, at every
 * zoom. An end nobody knows fades over a set number of px, so it never claims a length. Nothing
 * reaches past the dot: near it, names move to the left. A name starts where its shape can be seen.
 *
 * A layout stays right as `now` moves on, for as long as the app is open. Prepare again if the clock
 * jumps back. `tuning.ts` holds every number that is a matter of taste.
 */
export { prepare, type Item, type Measure, type Prepared, type Room, type Rows } from "./prepare";
export { layout, membersOf, moreItems, type Group, type Layout, type Mark, type ShapeStop } from "./frame";
export { hit, type Hit } from "./hit";
export { NAME_RISE_PX } from "./tuning";
