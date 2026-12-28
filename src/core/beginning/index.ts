// What the universe was like in its first billion years: the figures the beginning is drawn from,
// and what to call the time a person is looking at. In years after the Big Bang.

import { atTheBigBang, secondsSince, YEAR_SECONDS, type Moment } from "../time";

/**
 * The fog clears and light can travel. It took a while: atoms formed from about 290,000 years on,
 * and by about 380,000 the way was clear.
 * https://www.esa.int/Science_Exploration/Space_Science/Planck/Planck_and_the_cosmic_microwave_background
 * https://en.wikipedia.org/wiki/Chronology_of_the_universe
 */
export const FOG_CLEARS_FROM = 290_000;
export const LIGHT_IS_FREE = 380_000;

/**
 * The first stars. Nobody knows when to better than a factor of a few: "as early as 100 million
 * years" and 200 to 400 million are both NASA's. So they come on gradually.
 * https://science.nasa.gov/mission/webb/science-overview/science-explainers/what-were-the-first-stars-like
 * https://science.nasa.gov/mission/webb/early-universe/
 */
export const FIRST_STARS = 100e6;
/** By the oldest galaxy seen so far, at 280 million years, there are galaxies. Same page. */
export const FIRST_GALAXIES = 280e6;

/**
 * About 10 billion K at one second (the chronology above), cooling with the square root of time, so
 * still over 30 million K after a day. The middle of the Sun is 15 million: https://science.nasa.gov/sun/facts/
 */
const FIRST_DAY = 1 / 365.25;
/** The light set free was a 3000 K glow. It stretched out of sight over the next few million years. */
export const GLOW_IS_GONE = 5e6;

const AGES: readonly { from: number; name: string }[] = [
  { from: 0, name: "hotter than the heart of the Sun" },
  { from: FIRST_DAY, name: "a glowing fog no light can cross" },
  { from: LIGHT_IS_FREE * 0.9, name: "the fog clears, and light breaks free" },
  { from: 1e6, name: "the first light, fading" },
  { from: GLOW_IS_GONE, name: "the long dark, before any star" },
  { from: FIRST_STARS, name: "the first stars" },
  { from: FIRST_GALAXIES, name: "the first galaxies" },
];
const LAST_YEAR = 1e9;
const AT_THE_BIG_BANG = "about 13.8 billion years ago";

/** Each name fades in and out over this share of a power of ten in time. */
const FADE_DECADES = 0.06;

export interface Age {
  name: string;
  /** 0 to 1. A name fades out toward the end of its age, and the next one fades in. */
  strength: number;
}

/** What to call the time in the middle of the screen. Null outside the first billion years. */
export function ageAt(center: Moment, secPerPx: number): Age | null {
  const seconds = secondsSince(center);
  if (atTheBigBang(center, secPerPx)) return { name: AT_THE_BIG_BANG, strength: 1 };
  const years = seconds / YEAR_SECONDS;
  if (years >= LAST_YEAR) return null;
  const i = AGES.findLastIndex(({ from }) => years >= from);
  const { from, name } = AGES[i];
  const until = AGES[i + 1]?.from ?? LAST_YEAR;
  const inside = Math.min(from > 0 ? Math.log10(years / from) : Infinity, Math.log10(until / years));
  return { name, strength: Math.min(1, inside / FADE_DECADES) };
}
