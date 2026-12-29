// Prepares the layout of a person's entries beside the screen, so the line never stops for it.

import { buffersOf, pack, prepare, type Growth, type Item, type Picture, type Room } from "@/core/layout";
import type { Moment } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";

export interface Job {
  items: readonly Item[];
  photos: readonly Picture[];
  now: Moment;
  room: Room;
  growth: Growth;
  /** Every width it will need: there is no font here to measure with. */
  widths: ReadonlyMap<string, number>;
}

addEventListener("message", ({ data }: MessageEvent<Job>) => {
  const { items, photos, now, room, growth, widths } = data;
  const prepared = prepare(items, { zones: intlZones, now, room, photos, growth, measure: (text) => widths.get(text) ?? 0 });
  const packed = pack(prepared, items, photos);
  postMessage(packed, { transfer: buffersOf(packed) });
});
