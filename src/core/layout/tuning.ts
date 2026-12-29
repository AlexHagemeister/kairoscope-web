// The numbers that set how the line looks when it is full. All are in px unless they say otherwise,
// and all are free to change: the rules in index.ts hold for any of them.

/** From one lane to the next. Holds a name and the shape under it. */
export const LANE_PX = 28;
/** A name's baseline sits this far above its shape. */
export const NAME_RISE_PX = 7;
/** At a size of 1, and more up to this size. Then it stays, so that a name that grows past one keeps out of the lane above. */
export const RISES_TO = 1.25;
export const nameRise = (size: number) => NAME_RISE_PX * Math.min(size, RISES_TO);
/** The letters of a name stand this tall on its baseline, at a size of 1. */
export const NAME_TALL_PX = 11;
/** Most lanes on each side of the line, however tall the screen. Fewer is calmer. */
export const MAX_OWN_LANES = 6;
export const MAX_HISTORY_LANES = 4;

/** From the baseline of the ruler's labels up to history's first shape, and up to MOST where that costs no lane. More than from lane to lane, so that names and dates are never one list. */
export const HISTORY_GAP_PX = 30;
export const MOST_HISTORY_GAP_PX = 40;
/** From the tallest tick down to the numbers' rings, and up to MOST where that costs no lane. */
export const GROUP_GAP_PX = 10;
export const MOST_GROUP_GAP_PX = 22;
/** The row for groups, over a person's first lane. With photos it lies under them, and holds the names of moments too. */
export const GROUP_ROW_PX = 24;
/** A number stands in a ring this tall, wider when it needs to be. The ring says that it holds something, and is not the ruler's. */
export const RING_PX = 22;
/** Between the digits and the ring's ends, both together. */
export const RING_PAD_PX = 13;
/** The row for what is only counted, below the last lane. Smaller, and a thumb meant for it finds what is under it. Its letters end 2 px above the end of it. */
export const MORE_ROW_PX = 22;

/** A person's photos stand in a row of their own, first under the ticks. They grow up to MOST, but leave a person's lanes half the room, and what is too little for a lane goes to them. Where they would be under LEAST there is no such row. One px more, and a phone 844 tall loses its fourth lane. */
export const LEAST_PICTURE_PX = 36;
export const MOST_PICTURE_PX = 87;
/** The row is this much taller than its pictures, for the corners of what lies fanned out in a stack. */
export const PICTURE_ROW_PX = 3;
/** The baseline of a moment's name, this far under its picture. */
export const PICTURE_NAME_PX = 17;
/** A longer one is cut short. Then nearly every name fits as soon as its picture stands apart from the next. */
export const MAX_PICTURE_NAME_PX = 130;
/** Clear space around such a name, to other names and numbers, and to the pictures beside its own. It swells over the next px of it, and what its letters grow by. */
export const PICTURE_NAME_GAP_PX = 14;
export const NAME_TO_PICTURE_PX = 4;
export const PICTURE_NAME_FADE_PX = 32;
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

/**
 * A screen this low is a phone held sideways, and there width is plenty and height is not. So photos go before lanes: one
 * lane stays beside them. The lowest rows stand between the buttons in the corners, and `more` beside the "?", level with
 * the last lane and not under it. The styles say the same number (line.module.css).
 */
export const SIDEWAYS_PX = 440;
/** From the tallest tick to what is under it there. */
export const SIDEWAYS_GAP_PX = 6;
/** And from the ruler's labels up to history's first shape. One px less, and names and dates are one list. */
export const SIDEWAYS_HISTORY_GAP_PX = 22;
/** Between the last name in the lane there and the words for how many more there are. Less, and they read as one name. */
export const MORE_GAP_PX = 28;
/** What comes near a button in a corner is gone before it is under it, over this much. */
export const CORNER_FADE_PX = 24;

/** Half of a finger's 44 px: this near to a thing, it may be meant. */
export const FINGER_PX = 22;

/** Nothing on the line is drawn narrower than this. */
export const MIN_SHAPE_PX = 6;
/** Clear space between two neighbors in a lane. */
export const GAP_PX = 14;
/** A longer name is cut short with "…". */
export const MAX_NAME_PX = 170;
/** A name stays this far from the left edge while its shape runs off it. */
export const NAME_INSET_PX = 16;
/** How far a span fades out past an end that nobody knows. The same at every zoom, so it claims no length. */
export const UNKNOWN_FADE_PX = 70;

/** Things swell out of the line, and thin out as one goes too close, while the zoom changes by this factor. Numbers and stacks join and part over the same. Less, and names switch on. */
export const FADE_ZOOM = 1.5;
/** How early in that what swells gets its strength: 1 for evenly. Larger, and it switches on small. */
export const ARRIVES_EARLY = 1.5;

/** How things grow as one goes closer. Sizes are shares of what things are drawn at elsewhere: a name of 1 is 13 px. */
export interface Growth {
  /** Once it has come in. Smaller, and it cannot be read when the zoom rests there. */
  readonly smallest: number;
  /** The share of that at which it begins to swell out of the line. Larger, and it fades in more than it grows. */
  readonly swells: number;
  /** Once one is as close as it is in scale. Larger, and names meet sooner, and the furthest ones reach what is over them. */
  readonly largest: number;
  /** The same for a person's own spans, which are held at the edge of the screen up close. Larger, and they are the loudest thing at home. */
  readonly largestSpan: number;
  /** What leaves because one has gone too close grows by this much more as it thins out. What is wider than the screen does not. */
  readonly passing: number;
  /** How much more of it comes early on, 0 for the same all the way, below 1. More, and it hardly moves later. */
  readonly early: number;
  /** It takes at least this much zooming, as a natural log. Less, and two names could meet again as one goes closer (the test in size.test.ts says so). */
  readonly least: number;
  /** And at most this much. More, and what is there for long hardly moves. */
  readonly most: number;
}
export const GROWTH: Growth = { smallest: 0.75, swells: 0.6, largest: 1.3, largestSpan: 1.2, passing: 1.2, early: 0.5, least: 4, most: 9 };
/** For Alex to compare on his phone, at /app?grows=more and less. Once he has picked, both go, and with them `growthFrom` in things.ts. */
export const GROWS_MORE: Growth = { ...GROWTH, smallest: 0.62, largest: 1.5, largestSpan: 1.35, passing: 1.25 };
export const GROWS_LESS: Growth = { ...GROWTH, smallest: 0.86, largest: 1.12, largestSpan: 1.08, passing: 1.1 };
/** The numbers in rings, whose row holds no larger ones: from where one parts from its neighbor. */
export const LARGEST_NUMBER = 1;
/** The names under pictures, close over the first lane. Larger, and the two names read as one text. */
export const LARGEST_PICTURE_NAME = 1.1;
/** An item that would show for less than this factor of zoom does not show at all. It would only flicker. */
export const LEAST_WINDOW = 3;

/** Groups form at least this far apart, a finger wide. Larger means fewer numbers, further from what they count. */
export const GROUP_SPACING_PX = 44;
/** Once a whole life is this narrow, less than one name, all of it gathers into one group. */
export const LIFE_PX = 80;
/** A life counts as at least this long there, so a first entry is not swallowed. */
export const LEAST_LIFE_YEARS = 30;

/** The width these are tuned for. A constant, because a turned phone must not reshuffle the lanes. */
export const PHONE_PX = 390;
/** With this many years or more across a phone, spans go before events in every lane: a life reads as its chapters. The lanes change over one by one around it. Larger, and moments last further out. */
export const CHAPTERS_YEARS = 20;
/** Closer than that, events go first in this many of the lanes furthest from the line. */
export const EVENT_LANES = 1;
/** A loose event wider than this many screens gives its lane to closer things, if they need it. */
export const EVENT_YIELDS_SCREENS = 1;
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
/** History this many screens wide is no longer in scale, and leaves. */
export const HISTORY_LEAVES_SCREENS = 30;
/** History that began this close to the dot is as good as now at that zoom, and leaves. */
export const HISTORY_FROM_DOT_PX = 8;
/** The same at the other end: what is dated from the Big Bang and this close to it is as good as the Big Bang, and leaves. */
export const HISTORY_FROM_BIG_BANG_PX = 8;
/** What is too early to stand apart at any zoom shows beside it once a pixel is this many seconds, near the closest. */
export const EARLIEST_SEC_PER_PX = 1e-4;
