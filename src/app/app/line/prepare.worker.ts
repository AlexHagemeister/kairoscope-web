// Prepares the layout of a person's entries beside the screen, so the line never stops for it.

import { pack, prepare, type Item, type Room } from "@/core/layout";
import type { Moment } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";

export interface Job {
  items: readonly Item[];
  now: Moment;
  room: Room;
  /** Every width it will need: there is no font here to measure with. */
  widths: ReadonlyMap<string, number>;
}

addEventListener("message", ({ data }: MessageEvent<Job>) => {
  const { items, now, room, widths } = data;
  const prepared = prepare(items, { zones: intlZones, now, room, measure: (text) => widths.get(text) ?? 0 });
  const packed = pack(prepared, items);
  postMessage(packed, { transfer: [packed.entries.buffer, packed.tree.buffer] });
});
