// The one button's drawing: a wheel of a watch, and the jewel it turns on.

const MIDDLE = 12;
const at = (radius: number, turn: number) =>
  `${(MIDDLE + radius * Math.sin(turn * 2 * Math.PI)).toFixed(2)} ${(MIDDLE - radius * Math.cos(turn * 2 * Math.PI)).toFixed(2)}`;
/** So many short lines around the middle, from one distance to another. The first points up. */
const around = (count: number, from: number, to: number) =>
  Array.from({ length: count }, (_, i) => `M${at(from, i / count)}L${at(to, i / count)}`).join("");

export const TEETH = 20;
const teeth = <path d={around(TEETH, 8.2, 10.4)} strokeWidth={0.9} />;
const rim = <circle cx={MIDDLE} cy={MIDDLE} r={8.2} strokeWidth={0.9} />;
const spokes = <path d={around(5, 3.9, 8.2)} strokeWidth={0.8} />;
const hub = <circle cx={MIDDLE} cy={MIDDLE} r={3.7} strokeWidth={0.8} />;
const jewel = <circle data-jewel cx={MIDDLE} cy={MIDDLE} r={1.7} />;

/** Alex chose it (DESIGN.md, "The one button"). */
export const WHEEL = <>{rim}{teeth}{spokes}{hub}{jewel}</>;
