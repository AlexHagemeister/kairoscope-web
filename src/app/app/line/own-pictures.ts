import { useMemo, useState } from "react";
import { isBare, sameTiming, spokenName, type Entry } from "@/core/entry";
import type { Item, Picture } from "@/core/layout";
import type { Photo } from "@/core/photo";
import type { Album, Sending } from "../album";
import type { Mine } from "../person";
import type { LoadPicture } from "./pictures";

/**
 * What there is of the person's own: their entries, and those of photos by themselves that are still
 * being made. One that says nothing shows only with a photo, also one that is still on its way or was not added.
 */
export function useOwnEntries(entries: ReadonlyMap<string, Entry>, { photos, bare, awaited }: Album): ReadonlyMap<string, Entry> {
  return useMemo(() => new Map([
    ...Array.from(bare, ([id, timing]): [string, Entry] => [id, { id, name: "", timing, version: 0, changedAt: "" }]),
    ...[...entries].filter(([id, entry]) => !isBare(entry) || photos.has(id) || awaited.has(id)),
  ]), [entries, photos, bare, awaited]);
}

/** The same for the layout. A new list only when it says something else, since every one is laid out again. */
export function useOwnItems(entries: ReadonlyMap<string, Entry>, pictures: ReadonlyMap<string, OwnPicture> | null): readonly Item[] {
  const [items, setItems] = useState<readonly Item[]>([]);
  const next = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { entryId } of pictures?.values() ?? []) counts.set(entryId, (counts.get(entryId) ?? 0) + 1);
    return Array.from(entries.values(), (entry): Item & Pick<Entry, "timing"> =>
      ({ id: entry.id, kind: "own", name: spokenName(entry, counts.get(entry.id)), ...(isBare(entry) && { unnamed: true }), timing: entry.timing }));
  }, [entries, pictures]);
  const was = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  if (next === items) return items;
  const isSame = next.length === items.length && next.every(({ id, name, unnamed, timing }) => {
    const old = was.get(id);
    return old !== undefined && old.name === name && old.unnamed === unnamed && sameTiming(old.timing as typeof timing, timing);
  });
  if (isSame) return items;
  setItems(next);
  return next;
}

/** A photo on the line: one the server has, or one still on its way. */
export type OwnPicture = Picture & ({ photo: Photo; sending?: undefined } | { photo?: undefined; sending: Sending });

/** What the entry's own row of photos knows it by. */
export const idInRow = ({ photo, sending }: OwnPicture) => photo?.id ?? sending!.key;

/**
 * The person's photos for the line, by what the line knows each by. One that arrives keeps the name it had on its way, so
 * nothing moves when it does. Null until it is known what there is.
 */
export function useOwnPictures(album: Album): ReadonlyMap<string, OwnPicture> | null {
  const { photos, sending, arrived, isRead } = album;
  return useMemo(() => {
    if (!isRead) return null;
    const pictures = new Map<string, OwnPicture>();
    for (const photo of [...photos.values()].flat()) {
      const { entryId, taken, place, width, height } = photo;
      const id = arrived.get(photo.id) ?? photo.id;
      pictures.set(id, { id, entryId, taken, place, ratio: width / height, photo });
    }
    for (const one of sending) {
      const { key: id, entryId, place, facts } = one;
      // Until its file has been read there is nothing to show, and no telling where.
      if (facts && !pictures.has(id)) pictures.set(id, { id, entryId, taken: facts.taken, place, ratio: facts.width / facts.height, sending: one });
    }
    return pictures;
  }, [photos, sending, arrived, isRead]);
}

const same = (a: Picture, b: Picture) =>
  a.entryId === b.entryId && a.place === b.place && a.ratio === b.ratio && (a.taken === b.taken || JSON.stringify(a.taken) === JSON.stringify(b.taken));

/** The same photos for the layout. A new list only when one comes, goes, or belongs elsewhere, and not for every bit that is sent. */
export function usePlaces(pictures: ReadonlyMap<string, OwnPicture> | null): readonly Picture[] | null {
  const [places, setPlaces] = useState<readonly Picture[] | null>(null);
  const isSame = places === null || pictures === null ? places === pictures
    : places.length === pictures.size && places.every((was) => {
      const is = pictures.get(was.id);
      return is !== undefined && same(was, is);
    });
  if (isSame) return places;
  const next = pictures && Array.from(pictures.values(), ({ id, entryId, taken, place, ratio }): Picture => ({ id, entryId, taken, place, ratio }));
  setPlaces(next);
  return next;
}

/** Loads a photo's small copy for the line. One on its way was made small here. */
export const loaderFor = ({ album, photos }: Mine, find: (id: string) => OwnPicture | undefined): LoadPicture => async (id) => {
  const picture = find(id);
  if (!picture) throw new Error("Gone");
  if (picture.photo) return album.small(picture.photo.id);
  const answer = await photos.look(picture.sending.file);
  if (!answer.ok) throw new Error(answer.error);
  const url = URL.createObjectURL(answer.small);
  // Long enough to be drawn once.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return url;
};
