/**
 * How a person says when. Three ways lead to the same GivenDate, and none asks for more than they
 * remember (VISION invariant 4):
 *
 *   readWhen("around 2009", context)          // their words
 *   tapped(disc, stand, grain, i, limits)     // turning the disc
 *   pointedAt(moment, view, context)          // a finger on the line
 *
 * All of it is pure, so a native app reuses it or rebuilds it from the tests. `now`, the zone, and
 * what is already on the person's line are passed in.
 */
export { justNow, type WhenContext } from "./build";
export { isOnTheDot, pointedAt } from "./point";
export { inTheirWords, readWhen, type Reading, type Unread } from "./read";
export { canBeAround } from "./steps";
export { lookAt, lookAtPin, lookAtPlaced, lookAtPut, lookAtShown, pinOf } from "./look";
export { holds, notice, type Noticed } from "./notice";
export {
  covers, current, given, goOn, leaveOpen, place, reshape, say, saidNothing, takeName, toggleAround, told, turnedTo, turnTo, unsaid, wordsFor, type Giving, type Side,
} from "./giving";
export {
  alikeAt, dateAt, discAt, engraved, GRAINS, isBlank, isLit, limitsOf, loosen, markAt, placeAt, restAt, RINGS, spanOf, standing, stops, take, tapped, timeAt, toldOf,
  type Disc, type DiscTime, type Engraved, type Grain, type Limits, type Stand, type Turn,
} from "./disc";
