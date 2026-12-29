import { sameContent, type Entry, type EntryContent } from "@/core/entry";
import type { EntryTiming, GivenDate } from "@/core/time";
import type { EntriesClient, SaveAnswer, Unsaved } from "../../entries-client";

/** A photo they picked, that the line does not have yet. */
export interface Chosen {
  key: string;
  file: File;
  /** The head of its file has been read. */
  looked?: boolean;
  /** What it is known by when it is picked again on a later visit. */
  mark?: string;
  taken?: GivenDate;
  /** Why it cannot be added, in words and as a code. */
  problem?: string;
  error?: string;
  /** The same photo is on the line, or on its way there. */
  there?: boolean;
}

/** Something that was put up. Its screen may close, and open again, before the server has answered. */
export interface Way {
  content: EntryContent;
  /** Put up with it. */
  sent: ReadonlySet<File>;
  /** What is picked for it now, wherever it stands. Files do not outlive the page, and until then nobody has to pick them again. */
  files: readonly Chosen[];
  /** Nobody waits for it any more, and what is kept of it is a draft of its own. */
  isApart: boolean;
  /** Tells the screen it was opened on again. */
  here: ((answer: SaveAnswer) => void) | null;
}

/** By draft. One that was thrown away, or put up again, is not there any more, or is another. */
export const ways = new Map<string, Way>();

/** How many photos there are to something not kept yet that is nothing else, while their files are here. */
export const onlyPhotos = ({ base, content, when, draft }: Unsaved): number =>
  base || content.name || content.words || when ? 0 : ways.get(draft)?.files.length ?? 0;

/**
 * These were picked again, and are looked after now. So something not kept yet that is only photos, whose files went with
 * an earlier page, no longer counts them. It is gone with the last of them, and keeps those that are still missing.
 */
export function settled(entries: Pick<EntriesClient, "keep" | "unsaved" | "discard">, marks: ReadonlySet<string>): void {
  for (const one of entries.unsaved()) {
    const { base, content, when, sent, draft, photos = 0 } = one;
    if (base || content.name || content.words || when || sent.length > 0 || ways.has(draft)) continue;
    const left = one.marks?.filter((mark) => !marks.has(mark)) ?? [];
    const count = photos - ((one.marks?.length ?? 0) - left.length);
    if (count === photos) continue;
    if (count > 0) entries.keep({ ...one, photos: count, marks: left }, one);
    else entries.discard(one);
  }
}

/**
 * Photos that nobody has said a date for stay as something not kept yet, and hold up none of the others. However often
 * some are left, they are one pile with one answer, each in it once, and without those in `went`, which go up now.
 */
export async function wait(
  entries: Pick<EntriesClient, "keep" | "unsaved" | "discard">, files: readonly Chosen[], went: readonly File[], timing: EntryTiming,
  isSame: (a: File, b: File) => Promise<boolean>,
): Promise<void> {
  const piles = entries.unsaved().filter((one) => one.chosen === false && onlyPhotos(one) > 0);
  const taken = [...went];
  const all: Chosen[] = [];
  for (const one of [...piles.flatMap(({ draft }) => ways.get(draft)!.files), ...files]) {
    let isIn = false;
    for (const other of taken) isIn ||= await isSame(one.file, other);
    if (isIn) continue;
    taken.push(one.file);
    all.push(one);
  }
  for (const pile of piles) {
    entries.discard(pile);
    ways.delete(pile.draft);
  }
  if (all.length === 0) return;
  const content: EntryContent = { name: "", timing };
  const marks = all.flatMap(({ mark }) => mark ?? []);
  const { draft } = entries.keep({ id: crypto.randomUUID(), content, base: null, photos: all.length, marks, chosen: false });
  ways.set(draft, { content, sent: new Set(), files: all, isApart: true, here: null });
  settled(entries, new Set(marks));
}

/** A screen is open for it, until what this returns is called with what is picked by then. */
export function standHere(draft: string, here: NonNullable<Way["here"]>): (files: readonly Chosen[]) => void {
  const way = ways.get(draft);
  if (way) way.here = here;
  return (files) => {
    if (way) Object.assign(way, { files, here: null });
  };
}

/** The photos that were put up go to the line now. Those picked since stay with what is written. */
export function part(files: readonly Chosen[], sent: ReadonlySet<File>): { put: File[]; left: Chosen[] } {
  return {
    put: files.filter((one) => sent.has(one.file) && !one.problem).map(({ file }) => file),
    left: files.filter((one) => !sent.has(one.file)),
  };
}

/** What is typed is a change of what landed from here on. */
export const asChange = (unsaved: Unsaved, base: Entry, photos: number): Unsaved => ({ ...unsaved, base, sent: [], photos: photos || undefined });

interface Owner {
  entries: Pick<EntriesClient, "unsaved" | "keep" | "discard">;
  album: { add(entryId: string, files: readonly File[]): unknown };
}

/** The answer came, and no screen is open for it. */
export function arrive({ entries, album }: Owner, draft: string, answer: SaveAnswer): void {
  const way = ways.get(draft);
  if (!way) return;
  const kept = entries.unsaved().find((one) => one.draft === draft);
  if (!answer.ok) {
    if (kept) {
      const still: Unsaved = { ...kept, sent: answer.unsaved.sent };
      entries.keep(still, still);
    }
    return;
  }
  ways.delete(draft);
  // Thrown away somewhere else, such as in another tab.
  if (way.isApart && !kept) return;
  const { put, left } = part(way.files, way.sent);
  if (put.length > 0) album.add(answer.entry.id, put);
  if (!kept) return;
  if (left.length === 0 && !kept.when && sameContent(kept.content, way.content)) return entries.discard(kept);
  const change = asChange(kept, answer.entry, left.length);
  entries.keep(change, change);
  if (left.length > 0) ways.set(draft, { ...way, files: left });
}
