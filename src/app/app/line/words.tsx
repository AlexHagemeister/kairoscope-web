import type { ReactNode } from "react";

// Alex's words, copied from the prototype. They change only at his direction, and words.test.tsx
// holds them to index.html.

export interface Card {
  head: ReactNode;
  rest?: ReactNode;
  /** How long it stays once fully there, in ms. */
  hold: number;
}

export const INTRO_CARDS: readonly Card[] = [
  { head: <b>kai·ro·scope <span>(n.)</span></b>, hold: 1300 },
  {
    head: <b><i>kairos</i>:</b>,
    rest: <>the opportune, lived moment; distinguished from <i>chronos</i>, quantitative clock time.</>,
    hold: 2200,
  },
  { head: <b><i>-scope</i>:</b>, rest: <>from <i>skopein</i>, to look at, to observe.</>, hold: 1900 },
  { head: <b><i>kairoscope</i>:</b>, rest: <>an instrument for observing the lived moment.</>, hold: 2200 },
];

export const HELP_TITLE = "Where does this go from here?";

export const HELP_TEXT = (
  <>
    <h2>{HELP_TITLE}</h2>
    <p>Most software shows your life as a feed: a stack with the newest thing on top and everything else sinking. A feed can tell you what is recent. It cannot show you how far apart two moments were, or what a season of your life looked like.</p>
    <p>Kairoscope is a different shape. A line instead of a stack. Anything you set down lands on the present moment and moves into the past with everything else, holding its place. Distance on the line is distance in your life.</p>
    <p>So the instrument becomes a place to put things. Drop a note or a photo onto the dot as it happens, or reach back and set one on the line where it belongs. Mark what recurs, birthdays and holidays, and watch them approach from the future, pass through the present, and repeat down the years like rings in a tree.</p>
    <p>And, if you choose, let the line fill itself: sync with your photos so they land on the line when they were taken, calendar events waiting up ahead. All of that is optional.</p>
    <p>Empty, it is still a clock. What it carries is up to you.</p>
    <span>tap anywhere to return</span>
  </>
);
