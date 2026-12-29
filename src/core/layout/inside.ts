import type { Inset } from "./prepare";
import { CORNER_FADE_PX } from "./tuning";

/** How strongly something in a row can show: all of it inside the row's ends, and less as it runs past one. */
export function shareInside({ left, right }: Inset, width: number, from: number, to: number): number {
  const past = Math.max(left > 0 ? left - from : 0, right > 0 ? to - (width - right) : 0);
  return Math.min(1, Math.max(0, 1 - past / CORNER_FADE_PX));
}
