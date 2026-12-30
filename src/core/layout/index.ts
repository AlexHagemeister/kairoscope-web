/**
 * What shows on the line: which entries and which history, where, and how strongly. Pure. It says
 * where things go and never draws them. A native app reuses it or rebuilds it from this note.
 *
 *   const prepared = prepare(items, { zones, now, room, measure, photos });  // when the data or height changes
 *   const { marks, groups, stacks, more } = layout(prepared, view, now);  // every frame
 *   hits(...)                                                        // when a finger taps
 *   openGroup(...)                                                   // when what it means is a group
 *
 * Preparing thousands of entries takes long enough to be felt. `pack` and `unpack` let it run beside
 * the screen, on another thread, and cost the screen little.
 *
 * THE SIDES. A person's own entries stand below the ruler, and history above it, over the ruler's labels. A
 * side goes by whose a thing is and by nothing else, so nothing ever changes sides. Below is where the
 * thumb is, and a person's own things are what they reach for. On both sides the first lane is the one
 * nearest the line. History can never take room from an entry, and turning history off is leaving it
 * out of `items`.
 *
 * LANES AND WINDOWS. Each item gets one lane, for good, and a window of zooms in which it shows
 * there. Both come from the dates and the names alone, never from what is on the screen, so nothing
 * changes as you travel, and nothing ever moves to another lane. Two neighbors in a lane touch at
 * one exact zoom, which is where the lesser one's window ends. Its name has a window of its own
 * inside that one, so names go before shapes. Everything fades inside its window and is gone at the
 * edge, so nothing pops, and nothing overlaps even while it fades.
 *
 * Adding or deleting an entry is new data, and can move others to new lanes. So can preparing again days later. Whoever draws can ease it.
 *
 * WHO GOES FIRST. Own spans, longest first, wherever they are seen whole and their name fits. With a
 * good part of a life in view they may take every lane, so a life reads as its chapters. Closer in,
 * what is still going keeps to the half nearest the line, spans that are over may take all but the furthest, and events
 * have the rest: loosest first, and next the ones that stand most alone. The further lanes change over one
 * by one, so they are never all empty in between. Then any span moves to where more of the free room is. A span with no room at any zoom is only ever
 * counted. History goes by importance, and the older first between equals.
 *
 * SCALE. Far inside a long span, it gives its lane to closer things that need it. If nothing does, it
 * stays. A loose event leaves once it is much wider than the screen, needed or not: a bar from
 * edge to edge says nothing about when. One dated to the day is not loose, and stays. History far out of scale always leaves, so up close the line
 * is a clock and the person's own.
 *
 * SIZE. Things grow as one goes closer, by the zoom and nothing else (size.ts). A name or a shape begins as a speck where its window
 * begins, and grows from there at one rate for everything, so all that is on the screen grows and shrinks together from the first bit of
 * a zoom. It stops at a largest size, which few reach, since at any zoom most of what shows came in not long before. Lanes are fitted for
 * the size a name has at each zoom once it has swelled, and that always grows more slowly than the room beside it, so names that stand
 * apart stay apart closer in. Numbers grow from where they part from a neighbor, and the one that parts from none shrinks as a whole life
 * draws away. Names under pictures swell as the room beside them opens. The places, the lengths of shapes, the lanes, and the pictures do not grow.
 *
 * GROUPS. An own entry that does not show is counted at its place on the line, in a group. One that is
 * too long up close to have a place there is out of scale, and leaves: it shows, or for an event is
 * counted, from further out.
 * One whose lane is taken where you are not far inside it, or further out, is counted in `more`:
 * `missed` in frame.ts says how far that is. It is not counted while you are further inside than that and it has yet to come in. So at
 * every zoom an own entry is shown, or counted once, or is something you are far inside of. When two groups are about to join, the smaller number fades out
 * and the larger one takes over its count, then slides to the middle of both. A number stands at the
 * middle of what it counts, up to about 100 px from any one entry. A moment that is its picture has no part in it. So an entry at the edge of the
 * screen can be counted by a number just past it.
 *
 * ROWS. Down from the line: the ticks, the numbers, a person's lanes, then their photos, with the names of moments right under
 * them. The photos stand under as many lanes as these entries make use of, and no more, so that no hole is left over them. That is
 * worked out in `prepare`, once for all zooms: the row never moves while one zooms or travels, only when entries change.
 *
 * PICTURES. A person's photos have a row of their own, the lowest, and never leave
 * it. The row is there only when they have photos, and only where a lane or more is left. A plumb line ties each to its time
 * on the ruler (plumb.ts). It breaks for names and numbers, and is gone where nobody knows the time that closely. A picture's middle is
 * its time, and a stack's the mean of what it shows, at every zoom: beside the dot half of it reaches past the dot. A photo stands
 * at the time it was taken if that lies inside its entry's time, and otherwise at its entry's place. A
 * place is a claim, so once the time it may be from is two screens wide it fades: the rule for a loose
 * event, and stricter, since a picture is no wider for being vague. Its entry can then still show it.
 *
 * MOMENTS WITH PHOTOS are their pictures: no lane, and nothing counts them (`Entry.pictured`). The name stands
 * under the picture, as long as all the stack shows is of that one moment, and gives
 * way to a picture near it, or sideways a number, and to a name that stands apart from further out. A name leaves where its
 * own moment is too loose to stand at one place, whatever its photo knows. A moment dated to the day whose
 * photos have all faded, close in, has a lane from there on, or is in `more`, and the one fades in as the
 * other goes. A span keeps its lane.
 *
 * STACKS. Photos too close to stand side by side lie in a stack, with the first few seen and a count.
 * Stacks are branches of a tree like the groups', so travel changes nothing and zooming only joins or
 * parts neighbors. As two near, both slide to where the joined one will stand, and the smaller goes
 * under the larger, so the picture on top never changes. A photo that has faded holds no place in it.
 *
 * HELD SIDEWAYS (`SIDEWAYS_PX`) there is little height and much width. Photos go before lanes there: one lane stays over
 * them, and the names of moments have no row of their own. They stand over their photos, in the row of the numbers, between
 * the lane and the photos. "and 3 more" stands level with the last lane, at the right, as it does upright for someone with photos.
 * What is as low as the buttons in the corners keeps clear of them, and fades near one as it would at the edge of the screen. Which
 * rows those are comes from `Room.corner` and `cornerRise` alone (`insetOf` in prepare.ts): with both at 0 every row has the whole width.
 * On the shortest screens the one lane of history reaches up beside the caption, and `clearOf` fades the names that would touch it.
 * A line runs on to that edge: an end that fades would say that nobody knows when.
 *
 * SHAPES are strengths along a length. A loose date is a slope as long as the date is loose, at every
 * zoom. An end nobody knows fades over a set number of px, so it never claims a length. Dots and numbers stand
 * around their times, also at the dot, where half of one is past it. No stretch and no lane's name reaches past
 * the dot: near it, names move to the left. A name starts where its shape can be seen.
 *
 * A layout stays right as `now` moves on, for as long as the app is open. Prepare again if the clock
 * jumps back. `tuning.ts` holds every number that is a matter of taste.
 */
export { isOnlyNow, prepare, widthsOf, type Entry, type Item, type Measure, type Prepared, type Room, type Rows } from "./prepare";
export { layout, membersOf, moreItems, trace, type Group, type Layout, type Mark, type ShapeStop } from "./frame";
export { clearOf, type Box } from "./clear";
export { hits, type Hit } from "./hit";
export { openGroup } from "./open-group";
export { buffersOf, pack, unpack, type Packed } from "./pack";
export { plumbOf, type PlumbPiece } from "./plumb";
export { picturesIn, widthOf, type Picture, type Sheet, type Stack } from "./pictures";
export { LARGEST_OF_ALL } from "./size";
export { LARGEST, MOST_PICTURE_PX, NAME_TALL_PX, nameRise, PLUMB_GAP_PX, SHEETS, SIDEWAYS_PX } from "./tuning";
