// The guidance row teaches one gesture at a time, and says nothing once they are known (DESIGN.md, "The main screen").

import { recall, remember } from "./memory";

export type Hint = "see" | "travel" | "zoom" | "now" | "add";

export const HINTS: Record<Hint, string> = {
  see: "Pinch to see all of time",
  travel: "drag sideways to travel",
  zoom: "Slide up or down to zoom",
  now: "tap the dot to add now",
  add: "tap the line to add there",
};

/** What this device knows its person to have done. */
export type Known = Readonly<Record<Hint, boolean>>;

const KEYS = { see: "history-seen", travel: "traveled", zoom: "slid", now: "tapped-dot", add: "tapped-line" } as const;

/** The first thing not done yet. */
export function nextHint(known: Known, { historyOn, canAdd }: { historyOn: boolean; canAdd: boolean }): Hint | null {
  // With history off there is little to see, however far out.
  if (!known.see && historyOn) return "see";
  if (!known.travel) return "travel";
  if (!known.zoom) return "zoom";
  if (!known.now && canAdd) return "now";
  if (!known.add && canAdd) return "add";
  return null;
}

/** How the line was just moved, and what that shows to be known. A pinch answers the hint about zooming, and says nothing of sliding before that. */
export function shownBy(moved: "travel" | "slide" | "pinch", hint: Hint | null): Hint | null {
  if (moved === "travel") return "travel";
  return moved === "slide" || hint === "zoom" ? "zoom" : null;
}

export function knownHere(): Known {
  // The row used to say how to move all the time. Who had seen history by then, or turned it off, has read it often enough.
  if (!recall("one-at-a-time")) {
    if (recall(KEYS.see) || recall("history-off")) for (const hint of ["travel", "zoom"] as const) remember(KEYS[hint], true);
    remember("one-at-a-time", true);
  }
  return { see: recall(KEYS.see), travel: recall(KEYS.travel), zoom: recall(KEYS.zoom), now: recall(KEYS.now), add: recall(KEYS.add) };
}

export const rememberKnown = (hint: Hint) => remember(KEYS[hint], true);
