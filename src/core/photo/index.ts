/**
 * A photo on an entry: the rules for adding one, shared by the server and every app.
 * src/app/api/v1/API.md describes how one travels. `file.ts` reads what a photo file says of itself.
 */
import { parseEntryId, parseWhen, sameTiming, type SaveCheck } from "../entry";
import { isStorableText, isVisibleText } from "../text";
import { compare, parseGivenDate, spanReach, type EntryTiming, type GivenDate, type Parsed } from "../time";

/** What a device says about a photo when it adds one. None of it but `place` ever changes. The full-size file may stay in the person's own library. */
export interface PhotoFacts {
  entryId: string;
  /** Where it goes among the entry's photos, lowest first. Two with the same place go by ID. */
  place: number;
  /** When it was taken, as the file says. Absent when the file does not say. */
  taken?: GivenDate;
  /** What the full-size file is. */
  type: PhotoType;
  /** How big the full-size file is. */
  bytes: number;
  /** The full-size photo in pixels, the right way up. */
  width: number;
  height: number;
}

/** Where the full-size photo is. */
export interface PhotoHome {
  /** Kairoscope keeps the full-size file. When false it has only the small copy, and the photo itself is in the person's library. */
  fullKept: boolean;
  /** What the person's photo library calls it, such as its iCloud identifier. Private, like the rest. */
  libraryId?: string;
}

/** Whether only a small copy is here. A photo that does not say is kept whole. */
export const isLinked = ({ fullKept }: Partial<PhotoHome>) => fullKept === false;

export interface Photo extends PhotoFacts, PhotoHome {
  /** A UUID, made on the device and written in lowercase. */
  id: string;
  /** From the same count as entries' versions. */
  version: number;
  /** When the server saved the last change, by the server's clock: an ISO 8601 string. */
  changedAt: string;
}

/** All that is left of a deleted photo, so that other devices learn it is gone. */
export interface DeletedPhoto {
  id: string;
  deletedAt: string;
}

/** SVG is left out on purpose: it can carry a script. */
export const PHOTO_TYPES = [
  "image/jpeg", "image/heic", "image/heif", "image/png", "image/webp", "image/avif", "image/gif",
] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];

/** A 48-megapixel photo is 5 to 25 MB. */
export const MAX_PHOTO_BYTES = 100_000_000;

/** The small copy: a JPEG no longer than this on its longest side, and never larger than the photo. */
export const SMALL_SIDE = 640;
export const SMALL_TYPE = "image/jpeg";
export const SMALL_QUALITY = 0.8;
export const MAX_SMALL_BYTES = 1_000_000;

export function smallSize({ width, height }: { width: number; height: number }) {
  const scale = Math.min(1, SMALL_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Which of a photo's two files. */
export type PhotoCopy = "full" | "small";

/** Why a photo cannot be added, and what to tell the person. Codes are part of the API. */
export const PHOTO_PROBLEMS = {
  invalid_request: "That did not work.",
  photo_type_unknown: "Kairoscope cannot keep that kind of file.",
  photo_too_large: "That photo is too large.",
} as const;
export type PhotoProblem = keyof typeof PHOTO_PROBLEMS;

/** Far longer than an iCloud identifier, which has no promised length. */
export const MAX_LIBRARY_ID_LENGTH = 500;
export const isLibraryId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_LIBRARY_ID_LENGTH && isVisibleText(value) && isStorableText(value);

const FIELDS = ["entryId", "place", "taken", "type", "bytes", "width", "height", "smallBytes", "fullKept", "libraryId"];
const isCount = (value: unknown, most: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= most;

export const isPhotoType = (type: unknown): type is PhotoType => PHOTO_TYPES.includes(type as PhotoType);
/** When a photo was taken, as a person would say it: nobody asks about the second. */
export function toMinute({ from, about }: GivenDate): GivenDate {
  const rest = { ...from };
  delete rest.second;
  delete rest.ms;
  return { v: 1, from: rest, about };
}

/**
 * When a photo that stands by itself was, or null when its file does not say. A camera's clock can
 * run ahead, and a day that has not come says nothing either.
 */
export function ownTime(taken: GivenDate | undefined, check: SaveCheck): EntryTiming | null {
  if (!taken) return null;
  const when = parseWhen({ start: toMinute(taken), end: null }, check);
  return when.ok ? when.value : null;
}

/**
 * What the person said about when, for photos that stand by themselves. "undated" is for the ones that
 * do not say themselves, and "all" is for all of them.
 */
export interface SaidWhen {
  timing: EntryTiming;
  of: "undated" | "all";
}

/** Whom an answer is for: those without a date, while there are any. A place held on the line is for all. */
export const answerIsOf = (own: readonly (EntryTiming | null)[], isHeld: boolean): SaidWhen["of"] =>
  !isHeld && own.includes(null) ? "undated" : "all";

/**
 * The same at the moment an answer is given. `own` is empty before any photo is picked, and then the
 * answer is for all that come. Null while nobody can tell yet: the photos are one thing with a title, or
 * are still being read. A title comes and goes with a letter ("yesterday evenin", "yesterday evening"),
 * so it is asked again once they stand by themselves.
 */
export function answerIsFor({ own, isOneThing, isRead }: { own: readonly (EntryTiming | null)[]; isOneThing: boolean; isRead: boolean }, isHeld: boolean): SaidWhen["of"] | null {
  if (own.length === 0) return "all";
  return isOneThing || !isRead ? null : answerIsOf(own, isHeld);
}

/** When each photo that stands by itself is, or null while nobody has said. `own` is the `ownTime` of each. */
export const photoTimes = (own: readonly (EntryTiming | null)[], said: SaidWhen | null): (EntryTiming | null)[] =>
  own.map((time) => (time && said?.of !== "all" ? time : said?.timing ?? null));

/** From the first to the last of some moments, by the day: what several photos cover together. */
export function covering(timings: readonly EntryTiming[], { zones, now }: Pick<SaveCheck, "zones" | "now">): EntryTiming | null {
  if (timings.every((one) => sameTiming(one, timings[0]))) return timings[0] ?? null;
  const dates = timings.flatMap(({ start, end }) => [start, end].filter((date) => date !== null && typeof date === "object"));
  const reaches = dates.map((date) => ({ date, ...spanReach(date, "unknown", zones, now) }));
  const first = reaches.toSorted((a, b) => compare(a.from, b.from))[0];
  const last = reaches.toSorted((a, b) => compare(b.to, a.to))[0];
  if (!first || !last) return timings[0];
  const start = toDay(first.date);
  if (timings.some(({ end }) => end === "ongoing")) return { start, end: "ongoing" };
  const end = toDay(last.date);
  if (!sameTiming({ start, end: null }, { start: end, end: null })) return { start, end };
  return { start, end: timings.some(({ end }) => end === "unknown") ? "unknown" : null };
}
/**
 * The same for hundreds, as someone would say it: "June 2009 to now". Over more than a year nobody
 * asks which day. Null when they are all of one day or less, or have no two ends.
 */
export function roughCover(cover: EntryTiming, { zones, now }: Pick<SaveCheck, "zones" | "now">): { from: GivenDate; to: GivenDate | "now" } | null {
  const { start, end } = cover;
  if (typeof start !== "object" || end === null || end === "unknown") return null;
  const isOngoing = end === "ongoing";
  const isNow = isOngoing || compare(spanReach(end, "unknown", zones, now).to, now) >= 0;
  const isLong = isOngoing || end.from.year - start.from.year > 1 || (end.from.year > start.from.year && (end.from.month ?? 1) >= (start.from.month ?? 1));
  const rough = (date: GivenDate) => (isLong && date.from.day !== undefined ? { ...date, from: { year: date.from.year, month: date.from.month } } : date);
  return { from: rough(start), to: isNow ? "now" : rough(end) };
}
function toDay(date: GivenDate): GivenDate {
  const { year, month, day, hour } = date.from;
  return hour === undefined ? date : { v: 1, from: { year, month, day }, about: date.about };
}

/** A photo someone picked for an entry. */
interface PickedPhoto {
  /** Its file has been read. */
  looked?: boolean;
  taken?: GivenDate;
}
/**
 * What the photos of an entry say about when it was: a date to offer, the first there is, or
 * "undated" to say that they have none. Null when there is nothing to say. The date is only ever
 * offered: using it is up to the person.
 */
export function whenTaken(photos: readonly PickedPhoto[], { kept, base, timing, chosen, unplaced }: {
  /** The photos the entry being changed has already, in order. One just picked comes before them. */
  kept: readonly Pick<Photo, "taken">[];
  /** When the entry being changed was, or null for a new one. */
  base: EntryTiming | null;
  /** When it is now, as far as they have said. */
  timing: EntryTiming;
  /** They said when themselves. For an entry being changed, somebody always has. */
  chosen: boolean;
  /** They are saying when in words that have no place on the line yet. */
  unplaced: boolean;
}): GivenDate | "undated" | null {
  // Their own answer comes first.
  if (base ? unplaced || !sameTiming(base, timing) : chosen) return null;
  // One moment out of a stretch of time is not when the stretch was.
  if (base && base.end !== null) return null;
  const isThere = ({ taken }: Pick<Photo, "taken">) => base !== null && taken !== undefined && sameTiming(base, { start: toMinute(taken), end: null });
  const picked = photos.find((one) => one.taken);
  // When it has the date of one of its photos, that has been answered.
  const from = picked ?? (base && !kept.some(isThere) ? kept.find((one) => one.taken) : undefined);
  if (from?.taken) return isThere(from) ? null : toMinute(from.taken);
  const allRead = photos.length > 0 && photos.every((one) => one.looked);
  return !base && !unplaced && allRead ? "undated" : null;
}

/** Where a photo goes that is added after the ones that are there. */
export const placeAfter = (places: readonly number[]) => places.reduce((most, place) => Math.max(most, Math.floor(place)), 0) + 1;

/**
 * What to move, and where, so that the photo at `index` stands one earlier. `photos` are an entry's,
 * in order. Usually only it moves, to between the two before it. When they share a place, which two
 * devices can bring about, nothing fits between them, and the row is numbered anew. Its new places
 * are before all the old ones. So move them in this order, and if that is cut off, those that have
 * moved stand in front as they should, and the rest behind them as they were.
 */
export function earlier<T extends { place: number }>(photos: readonly T[], index: number): [photo: T, place: number][] {
  const [before, last, photo] = [photos[index - 2], photos[index - 1], photos[index]];
  if (!last || !photo) return [];
  const between = before ? (before.place + last.place) / 2 : last.place - 1;
  if (between < last.place && (!before || between > before.place)) return [[photo, between]];
  const row = [...photos];
  row.splice(index - 1, 2, photo, last);
  const start = Math.floor(Math.min(...photos.map(({ place }) => place))) - row.length;
  return row.map((one, i) => [one, start + i]);
}

export const isPlace = (value: unknown): value is number => typeof value === "number" && Math.abs(value) <= 1e9;

/**
 * Reads a request to add a photo. A date is not checked against today: a camera's clock can be
 * wrong, and that must not keep a photo out. Without `fullKept` the full-size file is kept.
 */
export function parseNewPhoto(input: Record<string, unknown>): Parsed<PhotoFacts & PhotoHome & { smallBytes: number }, PhotoProblem> {
  const invalid = { ok: false, problem: "invalid_request" } as const;
  if (Object.keys(input).some((key) => !FIELDS.includes(key))) return invalid;
  const { place, type, bytes, width, height, smallBytes, fullKept = true } = input;
  const libraryId = input.libraryId ?? undefined;
  const entryId = typeof input.entryId === "string" ? parseEntryId(input.entryId) : null;
  if (!entryId || !isPlace(place) || typeof type !== "string") return invalid;
  if (!isCount(bytes, Number.MAX_SAFE_INTEGER) || !isCount(smallBytes, MAX_SMALL_BYTES)) return invalid;
  if (!isCount(width, 1_000_000) || !isCount(height, 1_000_000)) return invalid;
  if (typeof fullKept !== "boolean" || (libraryId !== undefined && !isLibraryId(libraryId))) return invalid;
  if (!isPhotoType(type)) return { ok: false, problem: "photo_type_unknown" };
  if (bytes > MAX_PHOTO_BYTES) return { ok: false, problem: "photo_too_large" };

  const facts = { entryId, place, type, bytes, width, height, smallBytes, fullKept, ...(libraryId !== undefined && { libraryId }) };
  if (input.taken === undefined || input.taken === null) return { ok: true, value: facts };
  const taken = parseGivenDate(input.taken);
  return taken.ok ? { ok: true, value: { ...facts, taken: taken.value } } : invalid;
}
