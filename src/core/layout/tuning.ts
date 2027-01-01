// The numbers that set how the line looks when it is full. All are in px unless they say otherwise,
// and all are free to change: the rules in index.ts hold for any of them.

import { YEAR_SECONDS } from "../time";

/** From one lane to the next. Holds a name and the shape under it. */
export const LANE_PX = 28;
/** A name's baseline sits this far above its shape. */
export const NAME_RISE_PX = 7;
/** At a size of 1, and more up to this size. Then it stays, so that a name that grows past one keeps out of the lane above. */
export const RISES_TO = 1.1;
export const nameRise = (size: number) => NAME_RISE_PX * Math.min(size, RISES_TO);
/** The letters of a name stand this tall on its baseline, at a size of 1. */
export const NAME_TALL_PX = 11;
/** Most lanes over the line, however tall the screen, and how many of them can be a person's spans. History stands over those that are in use, and has the rest. Fewer is calmer. */
export const MAX_HISTORY_LANES = 4;
export const MAX_OWN_LANES = 3;

/** From the baseline of the ruler's labels up to history's first shape, and up to MOST where that costs no lane. More than from lane to lane, so that names and dates are never one list. */
export const HISTORY_GAP_PX = 30;
export const MOST_HISTORY_GAP_PX = 40;
/** What hangs from the line: the baseline of the first names, this far under the tallest tick, and how much deeper the second ones hang. */
export const NAMES_PX = 17;
export const SIDEWAYS_NAMES_PX = 15;
export const DEPTH_PX = 24;
/** And as much deeper again, where both depths have two lines and there is room. Less, and two names of one date read as one text. */
export const APART_PX = 6;
/** Names of moments longer than this go on to a second line, between two words, and none of their lines is wider than the next. Smaller, and short names are broken that need not be. Larger, and fewer stand side by side. */
export const WRAPS_PX = 110;
export const MAX_LINE_PX = 140;
/** A break that leaves more than this of the width is not worth a second line. */
export const LEAST_NARROWER = 0.75;
/** From one line of a name to the next, at a size of 1. */
export const LINE_PX = 15;
/** Clear space between two names, and from a name to a hair that passes it. */
export const HANG_GAP_PX = 12;
export const HAIR_PAD_PX = 6;
/** A name near the present may reach past it by as much as the dot does. */
export const DOT_PX = 6;
/** A hair to a picture is there while none of its photos is further from it than this, and gone at the second. */
export const TRUE_PX = 4;
export const UNTRUE_PX = 10;
/** History rises out of the way of a person's spans before they come, while the zoom changes by this factor. Less, and it hops. */
export const RISE_ZOOM = 2;

/** The row for the names of moments, under their photos, where they have one line. Its letters end 2 px above the end of it. */
export const MORE_ROW_PX = 22;
/** From the deepest names to a picture, at least. */
export const OVER_PICTURE_PX = 12;

/** Names whose last baseline is nearer to the pictures than this read as their titles, and hang over no picture that is not of their moment. Larger, and upright screens of ordinary height have fewer names. */
export const TITLE_PX = 25;

/** A person's photos stand in a row of their own, at the foot of the screen. They grow up to MOST. Where they would be under LEAST there is no such row. */
export const LEAST_PICTURE_PX = 36;
export const MOST_PICTURE_PX = 87;
/** Names have a second line where the pictures are still this tall beside it: on upright screens from about 650 tall. Larger, and common phones in a browser have one line. Smaller, and the pictures of the lowest of them shrink to 67. */
export const WORTH_A_LINE_PX = 74;
/** The baseline of a moment's name, this far under its picture. */
export const PICTURE_NAME_PX = 17;
/** Where there is one line, a longer one is cut short. Then nearly every name fits as soon as its picture stands apart from the next. */
export const MAX_PICTURE_NAME_PX = 130;
/** One that speaks for others at the same time is cut here, before "and 2 more" on the same line. */
export const MAX_SHARED_NAME_PX = 100;
/** Clear space around such a name, to other names and numbers, and to the pictures beside its own. It swells over the next px of it, and what its letters grow by. */
export const PICTURE_NAME_GAP_PX = 14;
export const NAME_TO_PICTURE_PX = 4;
export const PICTURE_NAME_FADE_PX = 32;
/** Before that it lets go of the hair it hung from, over this much. Less, and it blinks from one place to the other. */
export const LETS_GO_PX = 48;
/** Two pictures of one moment that stand apart both have its name only when they are this far from each other. */
export const NAMED_AGAIN_PX = 240;
/** A picture's width over its height is kept to these, and what is past them is cut off. */
export const NARROWEST_PICTURE = 0.78;
export const WIDEST_PICTURE = 1.2;
/** Clear space between two pictures, as wide as they come, that begin to slide together. Once centers are FADE_ZOOM closer than that, they are one stack. */
export const PICTURE_GAP_PX = 18;
/** A stack shows this many of its photos. */
export const SHEETS = 3;
/** Once the time a photo may be from is this many screens wide, it leaves: standing anywhere would say when. The same as a loose event's. */
export const PICTURE_LEAVES_SCREENS = 2;

/** A screen this low is a phone held sideways, where height is scarce. Photos go before lanes there, and names hang at one depth over them. The styles say the same number (line.module.css). */
export const SIDEWAYS_PX = 440;
/** And from the ruler's labels up to history's first shape. One px less, and names and dates are one list. */
export const SIDEWAYS_HISTORY_GAP_PX = 22;
/** Between the last name in the lane there and the words for how many more there are. Less, and they read as one name. */
export const MORE_GAP_PX = 28;
/** What comes near the words for how many more there are is gone before it is under them, over this much. */
export const MORE_FADE_PX = 24;

/** Fainter than this, a thing is not there for a finger yet. */
export const TOUCHABLE = 0.3;
/** Half of a finger's 44 px: this near to a thing, it may be meant. */
export const FINGER_PX = 22;

/** On the line itself photos nearer to each other than this are one speck. */
export const SPECK_PX = 3;

/** Nothing on the line is drawn narrower than this. */
export const MIN_SHAPE_PX = 6;
/** From this width an event is a stretch and no longer a dot, and a span shows its slopes. */
export const OPEN_PX = 3 * MIN_SHAPE_PX;
/** Clear space between two neighbors in a lane. */
export const GAP_PX = 14;
/** A longer name on one line is cut short with "…". */
export const MAX_NAME_PX = 170;
/** Held sideways over photos there is no second line, and width to spare. So a name there is as long as two lines are elsewhere, and this long before "and 2 more". */
export const SIDEWAYS_NAME_PX = 270;
export const SIDEWAYS_SHARED_NAME_PX = 200;
/** A name stays this far from the left edge while its shape runs off it. */
export const NAME_INSET_PX = 16;
/** How far a span fades out past an end that nobody knows. The same at every zoom, so it claims no length. */
export const UNKNOWN_FADE_PX = 70;

/** Things swell out of the line, and thin out as one goes too close, while the zoom changes by this factor. Numbers and stacks join and part over the same. Less, and names switch on. */
export const FADE_ZOOM = 1.5;
/** How early in that what swells gets its strength: 1 for evenly. Larger, and it switches on small. */
export const ARRIVES_EARLY = 1.5;

// How things grow as one goes closer (size.ts). Sizes are shares of what things are drawn at elsewhere: a name of 1 is 13 px.
// A rate is how much of the zoom a size takes on: at 0.3, twice as close is 1.23 times as large.
/** What it has room for where it comes in. Smaller, and more things show, too small to read. */
export const SMALLEST = 0.64;
/** The share of that at which it begins, as a speck. Smaller, and it comes from further off. */
export const SWELLS_FROM = 0.5;
/** The same for a person's own over and under the line. Smaller, and beside names that can be read there are always some that cannot, which look like dirt. */
export const OWN_SWELLS_FROM = 0.72;
/** And a name that hangs is never smaller than this once it has come in. Its first rate is less, so that it grows for as long. */
export const SMALLEST_HANGING = 0.75;
export const HANGING_FIRST_RATE = 0.23;
/** It has swelled in full once the zoom has changed by this factor. More, and more names are too small to read. Less, and they arrive instead of growing. */
export const SWELL_ZOOM = 1.7;
/** The most a moment gets. Larger, and its name reaches the line in the lane over it. */
export const LARGEST = 1.35;
/** The same for a span, where one begins to go through it. Its name is there for longer than a moment's. Larger, and those are the loudest things there are. */
export const LARGEST_SPAN = 1.3;
/** Its rate where it comes in, below 1. Larger, and it is soon as large as it gets, and stands still. */
export const FIRST_RATE = 0.34;
/** Its rate by the time it is as large as it gets. Under 0.165 a name changes by less than 3 in 100 while the zoom changes by 1.2, and seems to stand still. */
export const LAST_RATE = 0.17;
/** The names of moments, close to their pictures. Larger, and one sideways reads as one text with the name in the lane over it. */
export const LARGEST_PICTURE_NAME = 1.1;
/** An item that would show for less than this factor of zoom does not show at all. It would only flicker. */
export const LEAST_WINDOW = 3;

/** Once a whole life is this narrow, less than one name, its names are gone. */
export const LIFE_PX = 80;
/** A life counts as at least this long there, so a first entry is not swallowed. */
export const LEAST_LIFE_YEARS = 30;

/** Seconds a px, from where a life counts as one number, however close together all of it is. */
export const LIFE_GATHERS = (LEAST_LIFE_YEARS * YEAR_SECONDS) / LIFE_PX;

/** The width these are tuned for. A constant, because a turned phone must not reshuffle the lanes. */
export const PHONE_PX = 390;
/** Wider than this it leaves even a free lane. It would be a bar across the screen that says nothing about when. */
export const EVENT_LEAVES_SCREENS = 2;
/** What is dated to the day, or closer, is not loose, and stays where its lane is free. The longest day has 25 hours. */
export const LOOSE_SECONDS = 25 * 3600;
/** A span wider than this many screens gives up its lane too, and hidden, it is no longer counted. Larger, and the longest things in a life stay as you go closer, but hide the shorter ones inside them. */
export const SPAN_YIELDS_SCREENS = 3;
/** The same for a span that is over, in the further lanes. Up close in its time it is what a person would look for there. */
export const OVER_YIELDS_SCREENS = 6;
/** The lanes of spans are given up one after the other, this factor of zoom apart: one fade out and one in. */
export const SPAN_STAGGER = FADE_ZOOM ** 2;
/** At the present, one goes only where another is at least this strong. Less, and for a moment no chapter can be read there. */
export const HANDS_OVER = 0.85;
/** In a single lane one that can be read stays until the zoom has changed by this factor since the next came in, unseen, and can be read too. Less, and that is too small. */
export const GROWN_ZOOM = 1.5;
/** Then they change over this factor of zoom. Less, and it is a switch. More, and two names are one on the other for longer. */
export const HAND_ZOOM = 1.2;
/** What one is this many screens inside of has been passed, a screen being a phone held upright here and in the rest of these, and is gone: a person's own and history alike. Larger, and a chapter is read closer in, but grows more slowly on the way there. */
export const PASSED_SCREENS = 30;
/** A chapter with no room for its name by then stays longer, by the first of these factors that gives it room. The first is for one that only comes in late. */
export const STAYS_LONGER = [1, 3, 9, 27, 81, Infinity];
/** But never closer in than this, in seconds a px: an hour across a phone. Further in there is only the running line. */
export const CLOSEST_LATE = 3600 / 390;
/** One goes through it over this factor of zoom before that. Larger, and it is large and faint for longer. */
export const PASS_ZOOM = 12;
/** But from no narrower than this many screens, so that its name lies within its own line however large it gets. */
export const INSIDE_SCREENS = 1.5;
/** Its rate as it goes. It begins at LAST_RATE, and what one is about to pass grows ever faster. */
export const PASS_RATE = 0.3;
/** How late in that it thins out: 1 for evenly. Larger, and it is loud when it is large. */
export const THINS_LATE = 1.5;
/** What began this close to the dot is as good as now at that zoom, and leaves. Of a person's own the number at the dot counts it. Smaller, and it has grown all it can before one is near it, and stands still. */
export const FROM_DOT_PX = 8;
/** A person's own counts as at least this old there. It gets older, and is not laid out anew for that. */
export const LEAST_AGE_SECONDS = 6 * 3600;
/** The same at the other end: what is dated from the Big Bang and this close to it is as good as the Big Bang, and leaves. */
export const HISTORY_FROM_BIG_BANG_PX = 8;
/** What is too early to stand apart at any zoom shows beside it once a pixel is this many seconds, near the closest. */
export const EARLIEST_SEC_PER_PX = 1e-4;
/** History comes in no further out than this, in seconds a px: a factor of 2 past the widest view of all of time on a phone 390 wide, and enough on one 320 wide for all to be there in full. From further out it would be as large as it gets before anyone sees it, and stand still. Closer, and it is too small to read in that view. */
export const FURTHEST_SEC_PER_PX = 5.2e15;
