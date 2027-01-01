/**
 * What shows on the line: which entries and which history, where, and how strongly. Pure. It says
 * where things go and never draws them. A native app reuses it or rebuilds it from this note.
 *
 *   const prepared = prepare(items, { zones, now, room, measure, photos });          // when the data or height changes
 *   const { marks, hangs, stacks, specks, more, life, rise } = layout(prepared, view, now);  // every frame
 *   hits(...)                                                                        // when a finger taps
 *
 * Preparing thousands of entries takes long enough to be felt. `pack` and `unpack` let it run beside
 * the screen, on another thread, and cost the screen little.
 *
 * THE SIDES. Above the line is what was going on: a person's spans nearest to it, over the row of dates, and history over those.
 * Below is what happened: their moments and photos, each from its own point on the line. A side goes by what a thing is, so nothing
 * ever changes sides, at any zoom. History is laid out apart, so it never takes room from a person, and turning it off is leaving it out of `items`.
 *
 * LANES AND WINDOWS. Each span gets one lane, for good, and a window of zooms in which it shows
 * there. Both come from the dates and the names alone, never from what is on the screen, so nothing
 * changes as you travel, and nothing ever moves to another lane. Two neighbors in a lane touch at
 * one exact zoom, which is where the lesser one's window ends. Its name has a window of its own
 * inside that one, so names go before shapes. Everything fades inside its window and is gone at the
 * edge, so nothing pops, and nothing overlaps even while it fades (but see ONE LANE).
 *
 * Adding or deleting an entry is new data, and can move others to new lanes. So can preparing again days later. Whoever draws can ease it.
 *
 * POINTS (points.ts). Each moment and each photo is a point on the line at its own time, at every zoom, or a soft stretch where nobody
 * knows it that closely. A moment and its first photo are one point. Points say that something is here, so nothing below the line is ever counted.
 *
 * WORDS (words.ts). A moment's name that is long goes on two lines, broken between words, where the room has the height for that: `Rows.lines`. That
 * and where it breaks are decided in `prepare`, by the name and the room, so they are the same at every zoom and place. All its lines are one box. On a
 * low upright screen one of two lines takes both depths (`Rows.takes`), and two of one time have one line each. Spans and history have one line.
 *
 * HAIRS. A moment's name hangs centered under its point on a hair, at one of two depths, or at one held sideways over photos. It has a
 * window of zooms too. A hair is in the way of the names it passes (`Hooks`), so none ever runs through one. What is loose has no
 * hair once it is a stretch, since a hair says "here", and so two of one date can hang one under the other. One that finds no room at any
 * zoom shares the name of the nearest that has, "Snow and 2 more", if the two may have been at one time. Names hang one after the other and
 * once each, and only if one finds neither room nor a name to share do all hang again, with that one first. A name close over the
 * pictures keeps clear of those that are not its own, since it would read as their title.
 *
 * WHO GOES FIRST. Spans, longest first, wherever they are seen whole and their name fits. Closer in, what is still going keeps to the
 * half of the lanes nearest the line, and one chapter at the present goes only where another stands. Then any span moves to where more of the free room is.
 * Moments: the named, then the loosest, and next the ones that stand most alone. Between those at one time, what was just added, and then by name. History goes by importance, and the older first between equals.
 *
 * ONE LANE. Two that touch at one zoom are both too faint to read around it. With more lanes another stands there. With one (`handOver`), the
 * one that can be read stays until the next has grown, unseen, and then one goes exactly as the other comes.
 *
 * COUNTED. A span in view with no lane there, or none at that zoom, is in `more`, however short it is, and gets its lane closer in. One
 * is not counted once you are far inside it (`missed` in frame.ts says how far). So at every zoom a span is shown, or counted once, or is
 * something you are far inside of. From `gathers` on out, where a whole life is narrower than a name, all of them are one stretch, `life`,
 * until that is as good as now.
 *
 * HISTORY RISES as a person's spans come (`rise`), by as many lanes as they make use of at that zoom, and the furthest lanes of it go.
 * Each lane of theirs is held over one run of zooms, so history rises once and sinks once. Someone without spans has all of it, as
 * someone signed out has.
 *
 * SCALE. Far inside a long span, it gives its lane to closer things that need it. If nothing does, it
 * stays. A loose event leaves once it is much wider than the screen: a bar from
 * edge to edge says nothing about when. One dated to the day is not loose, and stays. History far out of scale always leaves, so up close the line
 * is a clock and the person's own.
 *
 * SIZE. Things grow as one goes closer, by the zoom and nothing else (size.ts). A name or a shape begins as a speck where its window
 * begins, and grows from there, so all that is on the screen grows and shrinks together from the first bit of
 * a zoom. A name that hangs begins larger than the rest and grows a little slower, so that one that is there can be read. Everything stops at a largest size,
 * which few reach, since at any zoom most of what shows came in not long before. Room is kept for
 * the size a name has at each zoom once it has swelled, and that always grows more slowly than the room beside it, so names that stand
 * apart stay apart closer in. Names under pictures swell as the room beside them opens. The places, the lengths of shapes, the lanes, and the pictures do not grow.
 *
 * ROWS. Up from the line: the ticks, the dates, a person's spans, history. No room is kept for a lane that nothing is ever in.
 * Down from it: the ticks, the names, then the photos, with the names of moments right under
 * them. That is worked out in `prepare`, once for all zooms, and below the line no row ever moves.
 *
 * PICTURES. A person's photos have a row of their own, the lowest, and never leave it. A picture's middle is
 * its time, and a stack's the mean of what it shows, at every zoom: beside the dot half of it reaches past the dot. A photo stands
 * at the time it was taken if that lies inside its entry's time, and otherwise at its entry's place. A
 * place is a claim, so once the time it may be from is two screens wide it fades: the rule for a loose
 * event, and stricter, since a picture is no wider for being vague. Its entry can then still show it. A hair leads to a picture
 * only while every photo in its stack is from there, and gives way to a name it would run through.
 *
 * MOMENTS WITH PHOTOS are their pictures (`Entry.pictured`). The name stands
 * under the picture, as long as all the stack shows is of that one moment, and gives
 * way to a picture near it, and to a name that stands apart from further out. Where it cannot be there it hangs from its point like
 * any other. It lets go of the one place before it comes to the other (`Stack.naming`), so it is never read twice. A name leaves where its
 * own moment is too loose to stand at one place, whatever its photo knows. A span with photos keeps its lane.
 *
 * STACKS. Photos too close to stand side by side lie in a stack, with the first few seen and a count.
 * Stacks are branches of a tree, so travel changes nothing and zooming only joins or
 * parts neighbors. As two near, both slide to where the joined one will stand, and the smaller goes
 * under the larger, so the picture on top never changes. A photo that has faded holds no place in it.
 *
 * HELD SIDEWAYS (`SIDEWAYS_PX`) there is little height and much width. Photos go before lanes there: one lane over the line, which
 * history has where no span is, and one depth of names over the photos.
 * On the shortest screens that lane reaches up beside the caption, and `clearOf` fades the names that would touch it.
 * "and 3 more" stands level with the last lane in use, at the right, on every screen.
 * A line runs on to that edge: an end that fades would say that nobody knows when.
 *
 * SHAPES are strengths along a length. A loose date is a slope as long as the date is loose, at every
 * zoom. An end nobody knows fades over a set number of px, so it never claims a length. Points stand
 * around their times, also at the dot, where half of one is past it. No stretch reaches past
 * the dot, and no name by more than the dot itself does: near it, names move to the left. A span's name starts where its shape can be seen.
 *
 * A layout stays right as `now` moves on, for as long as the app is open. Prepare again if the clock
 * jumps back. `tuning.ts` holds every number that is a matter of taste.
 */
export { isOnlyNow, prepare, type Entry, type Item, type Prepared, type Room, type Rows } from "./prepare";
export { layout, moreItems, trace, type Hang, type Layout, type Mark, type ShapeStop } from "./frame";
export { clearOf, namesClearOf, type Box } from "./clear";
export { hits, isClear, type Hit } from "./hit";
export { buffersOf, pack, unpack, type Packed } from "./pack";
export { riseAt, type Speck } from "./points";
export { picturesIn, widthOf, type Picture, type Sheet, type Stack } from "./pictures";
export { footOf, linesOf, widthsOf, type Measure, type Words, type Written } from "./words";
export { LARGEST, MOST_PICTURE_PX, NAME_TALL_PX, nameRise, SHEETS, SIDEWAYS_PX, SPECK_PX } from "./tuning";
