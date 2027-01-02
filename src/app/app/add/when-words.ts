// What stands at the field for when, on the web and in the iPhone app alike.

import { formatGiven, type EntryTiming } from "@/core/time";
import type { Side } from "@/core/when";

/** What the field says while its words have no place on the line. */
export const UNPLACED = {
  unclear: "About when was it?",
  ahead: "That is still to come.",
  birth: "Kairoscope does not know when you were born. About when was it?",
};

/** What the field says while nothing is said yet. */
export const orType = (isStretch: boolean) => `or type it, like ${isStretch ? "“2003 to 2007”" : "“around 2009”"}`;

export function endWords(timing: EntryTiming, side: Side, locale: string): string {
  const end = timing[side];
  if (end === "ongoing") return "still going";
  if (end === "unknown" || end === null) return "not sure";
  return formatGiven(end, locale);
}
