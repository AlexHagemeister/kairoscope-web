// The world's history on the phone's line, as on the web: what a tap on it opens stays under the line, which goes on. What
// there is to read is the web's (describe.ts). Nothing of it is ever among what is the person's own.

import { describeHistory, HISTORY_ITEMS } from "@/app/app/line/describe";
import type { Things } from "@/app/app/line/things";
import type { Box } from "@/core/layout";

export { HISTORY_ITEMS };

/** As fine as its strength can be seen to change. */
const STEPS = 50;

export function createHistory(things: () => Things) {
  let isSeen = false;
  let read: string | null = null;
  let age = { name: "", strength: 0 };

  /** Opens it under the line, or closes what is open there. */
  function open(id: string | null) {
    if (id === read) return;
    read = id;
    things().setOpen(id ? [id] : []);
    native.tell("read", id ? JSON.stringify(describeHistory(id)) : "");
  }
  return {
    open,
    has: (id: string) => describeHistory(id) !== null,
    /** As one of several to choose from. */
    choice(id: string) {
      const { name, when } = describeHistory(id)!;
      return { entry: id, name, when };
    },
    /** Said in every frame that shows some. */
    seen() {
      if (!isSeen) native.tell("seen", "");
      isSeen = true;
    },
    /** What to call the time in view, near the beginning. Said in every frame there. */
    age(name: string, strength: number) {
      const next = { name: strength > 0 ? name : "", strength: Math.round(strength * STEPS) / STEPS };
      if (next.name === age.name && next.strength === age.strength) return;
      age = next;
      native.tell("age", JSON.stringify(next));
    },
    /** Words as wide as they are, in the middle of their row. A name of history that reaches up to them makes way. */
    words(row: Box | undefined, text: string, font: string, spacing: number, width: number): Box[] {
      if (!row || !text) return [];
      const half = (native.measure(text, font) + spacing * text.length) / 2;
      return [{ ...row, left: width / 2 - half, right: width / 2 + half }];
    },
    get ageName() {
      return age.name;
    },
  };
}
