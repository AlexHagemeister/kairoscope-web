// Prepares the layout of a person's entries beside the screen, so the line never stops for it.

import { buffersOf, pack, prepare, type Item, type Picture, type Room } from "@/core/layout";
import type { Moment } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";

export interface Job {
  items: readonly Item[];
  photos: readonly Picture[];
  now: Moment;
  room: Room;
  staysInside: boolean;
  /** Every width it will need: there is no font here to measure with. */
  widths: ReadonlyMap<string, number>;
}

addEventListener("message", ({ data }: MessageEvent<Job>) => {
  const { items, photos, now, room, staysInside, widths } = data;
  const prepared = prepare(items, { zones: intlZones, now, room, photos, staysInside, measure: (text) => widths.get(text) ?? 0 });
  const packed = pack(prepared, items, photos);
  postMessage(packed, { transfer: buffersOf(packed) });
});
