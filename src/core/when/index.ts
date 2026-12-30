/**
 * How a person says when. Three ways lead to the same GivenDate, and none asks for more than they
 * remember (VISION invariant 4):
 *
 *   readWhen("around 2009", context)          // their words
 *   offers(date, context), trail(...)         // tapping, one step at a time
 *   pointedAt(moment, view, context)          // a finger on the line
 *
 * All of it is pure, so a native app reuses it or rebuilds it from the tests. `now`, the zone, and
 * what is already on the person's line are passed in.
 */
export { justNow, type WhenContext } from "./build";
export { lookedAt, pointedAt } from "./point";
export { inTheirWords, readWhen, type Reading, type Unread } from "./read";
export { canBeAround, offers, trail, type Offer, type Step } from "./steps";
export { lookAt, lookAtPlaced, lookAtShown } from "./look";
export { holds, notice, type Noticed } from "./notice";
export {
  back, covers, current, given, goOn, leaveOpen, place, reshape, say, takeName, toggleAround, told, turnTo, unsaid, type Giving, type Side,
} from "./giving";
export {
  dateAt, discAt, engraved, GRAINS, isBlank, isLit, limitsOf, loosen, markAt, placeAt, restAt, RINGS, spanOf, standing, stops, take, tapped, timeAt, toldOf,
  type Disc, type DiscTime, type Engraved, type Grain, type Limits, type Stand, type Turn,
} from "./disc";
