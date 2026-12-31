// The one button's drawing: a wheel of a watch, and the jewel it turns on. It is all here, so that another one is
// one line: `WHEEL` at the bottom.

const MIDDLE = 12;
const at = (radius: number, turn: number) =>
  `${(MIDDLE + radius * Math.sin(turn * 2 * Math.PI)).toFixed(2)} ${(MIDDLE - radius * Math.cos(turn * 2 * Math.PI)).toFixed(2)}`;
/** So many short lines around the middle, from one distance to another. The first points up. */
const around = (count: number, from: number, to: number) =>
  Array.from({ length: count }, (_, i) => `M${at(from, i / count)}L${at(to, i / count)}`).join("");

export const TEETH = 20;
const teeth = <path d={around(TEETH, 8.2, 10.4)} strokeWidth={0.9} />;
const rim = <circle cx={MIDDLE} cy={MIDDLE} r={8.2} strokeWidth={0.9} />;
const spokes = (from: number, to: number) => <path d={around(5, from, to)} strokeWidth={0.8} />;
const jewel = (radius: number) => <circle data-jewel cx={MIDDLE} cy={MIDDLE} r={radius} />;

/** Three ways to shorten the spokes (DESIGN.md, "The one button"). */
const DRAWINGS = {
  hub: <>{rim}{teeth}{spokes(3.9, 8.2)}<circle cx={MIDDLE} cy={MIDDLE} r={3.7} strokeWidth={0.8} />{jewel(1.7)}</>,
  bigJewel: <>{rim}{teeth}{spokes(3, 8.2)}{jewel(3)}</>,
  deepRim: <><circle cx={MIDDLE} cy={MIDDLE} r={7.6} strokeWidth={2} />{teeth}{spokes(1.8, 6.7)}{jewel(1.9)}</>,
};

export const WHEEL = DRAWINGS.hub;
